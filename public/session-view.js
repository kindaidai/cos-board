import {prStageView} from './pr-view.js';

/** @typedef {'running'|'quiet'|'working-unknown'|'your-turn'|'external'|'lost'|'unlisted'} Motion */
/** @typedef {{key:Motion,label:string,count:number,anchor:string|null}} Tile */
/** @typedef {{anchor:string,label:string,motion:Motion,check:boolean,title:string}} Chip */
/** @typedef {{dot:'working'|'blocked'|'stopped'|'unknown',label:string,title:string}} PaneDot */
/** @typedef {{label:string,url:string|null,stage:string}} PrItem */
/** @typedef {{text:string,tone:'plain'|'warn',link:boolean}} StopLine */
/** @typedef {{anchor:string,kind:'task'|'session',id:string,motion:Motion,motionLabel:string,check:boolean,place:string,title:string,elapsed:string,now:{label:string,text:string}|null,stops:StopLine[],reason:string,panes:PaneDot[]|null,prs:{unmerged:PrItem[],merged:number},meta:string}} SessionCardView */
/** @typedef {{key:Motion,label:string,anchor:string,cards:SessionCardView[]}} Group */
/** @typedef {{state:'ok'|'ledger-error',message:string,tiles:Tile[],totals:string,chips:Chip[],groups:Group[],alerts:{level:string,message:string}[]}} SessionsView */

const labels={
  running:'動いている',quiet:'止まっている','working-unknown':'作業中（動きは不明）',
  'your-turn':'あなた待ち',external:'外部待ち',lost:'迷子',unlisted:'台帳に無いセッション',
};
export const motionOrder=Object.freeze(Object.keys(labels));
const time=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hour12:false});
const timestamp=value=>Number.isFinite(Date.parse(value))?Date.parse(value):null;
const placeOrder=label=>label==='?'?Infinity:label==='閉'?Number.MAX_VALUE:Number(label);

function motionOf(key,panes,herdr){
  if(key!=='working')return key;
  if(!herdr.ok)return 'working-unknown';
  if(panes.some(p=>p.status==='working'))return 'running';
  if(herdr.agentsPartial||!panes.length||panes.some(p=>!['idle','done'].includes(p.status)))return 'working-unknown';
  return 'quiet';
}

function placeOf(workspace,herdr){
  // src/contract.js の VALID_WORKSPACE と同じ英数字の ID に限る。
  if(typeof workspace?.id!=='string'||!/^[A-Za-z0-9]+$/.test(workspace.id)||!herdr.ok)return '?';
  if(workspace.present===false)return herdr.workspacesPartial?'?':'閉';
  return Number.isInteger(workspace.number)?String(workspace.number):'?';
}

function elapsed(now,updated){
  if(updated===null)return '';
  const minutes=Math.max(0,Math.floor((now-updated)/60000));
  if(minutes<60)return minutes+' 分前';
  if(minutes>=1440)return Math.floor(minutes/1440)+' 日前';
  return Math.floor(minutes/60)+' 時間'+(minutes%60?' '+minutes%60+' 分':'')+'前';
}

function latest({latestReport:report,latestNote:note,nextAction}){
  const item=note&&(!report||Date.parse(note.at)>Date.parse(report.at))?note:report;
  if(!item&&!nextAction)return null;
  const label=item?(item===report?'報告 ':'メモ ')+time.format(new Date(item.at)):'次の一手';
  return {label,text:(item?item.text:nextAction).replace(/\s+/g,' ').trim()};
}

function shortNames(cards){
  const names=new Set();
  for(const card of cards){
    for(const p of card.panes)if(p.repo)names.add(p.repo);
    for(const pr of card.prs??[])names.add(pr.label.split('#')[0]);
  }
  const result=new Map();
  for(const name of names){
    let short=name;
    for(let end=name.length-1;end>0;end--){
      if(name[end-1]!=='-')continue;
      const prefix=name.slice(0,end);
      if([...names].some(other=>other!==name&&other.startsWith(prefix))){
        short=name.slice(end);
        break;
      }
    }
    result.set(name,short);
  }
  // 元の名に戻したことで別の略称と重なる場合も解消する。
  for(;;){
    const counts=new Map();
    for(const value of result.values())counts.set(value,(counts.get(value)??0)+1);
    if(counts.size===result.size)return result;
    for(const [name,value] of result)if(counts.get(value)>1)result.set(name,name);
  }
}

function paneDot(p,names){
  const dot=['idle','done'].includes(p.status)?'stopped':p.status;
  const label=(names.get(p.repo)||p.name||p.paneId)+(p.role==='lead'?'(主)':'')+(p.agent==='claude'?'':' '+p.agent);
  return {dot,label,title:p.title};
}

function pullRequests(prs,names,stages){
  const unmerged=[];
  let merged=0;
  for(const {label,url} of prs){
    const stage=stages.get(url);
    if(stage?.stage==='merged'){merged++;continue;}
    const repo=label.split('#')[0];
    unmerged.push({label:names.get(repo)+label.slice(repo.length),
      url:url.startsWith('https://github.com/')?url:null,stage:prStageView(stage)?.headline??''});
  }
  return {unmerged,merged};
}

function waiting(card,turns){
  const task=card.kind==='task';
  const matches=turns.filter(t=>task?t.taskId===card.id:t.taskId===null&&t.workspace?.id===card.workspace.id);
  matches.sort((a,b)=>(timestamp(a.since)??Infinity)-(timestamp(b.since)??Infinity));
  const first=matches[0];
  const target=task?null:first?.label||first?.paneId;
  const text=first?'あなたの番 '+matches.length+' 件: '+(target?'【'+target+'】':'')+first.summary:'あなたの返事を待っています';
  return {since:timestamp(first?.since),line:{text:text+(task?'':'。この pane で直接答えます'),tone:'plain',link:task}};
}

function cardView(card,motion,{board,names,stages}){
  const task=card.kind==='task';
  const id=task?card.id:card.workspace.id;
  const updated=task?timestamp(card.updatedAt):null;
  const messages=task?new Set([card.needsCheck,card.askError,
    ...(board.checks??[]).filter(row=>row.id===id).map(row=>row.message)].filter(m=>m?.trim())):new Set();
  const stops=[];
  let order=updated;
  if(motion==='your-turn'){
    const {since,line}=waiting(card,board.turns);
    order=since??updated;
    stops.push(line);
  }
  if(motion==='unlisted')order=card.workspace.number;
  if(motion==='quiet')stops.push({text:'pane は全部止まっています。裏の処理か、次のきっかけを待っています',tone:'plain',link:false});
  if(motion==='working-unknown')stops.push({text:'pane の動きを確かめられません',tone:'plain',link:false});
  for(const text of messages)stops.push({text,tone:'warn',link:false});
  const view={
    anchor:'s-'+card.kind+'-'+id,kind:card.kind,id,motion,motionLabel:labels[motion],
    check:messages.size>0,place:placeOf(card.workspace,board.herdr),
    title:task?card.title||id:card.isCos?'CoS':card.workspace.label,
    elapsed:elapsed(Date.parse(board.generatedAt),updated),now:task?latest(card):null,
    stops,reason:task?card.reason:'',
    panes:board.herdr.ok?card.panes.map(p=>paneDot(p,names)):null,
    prs:pullRequests(task?card.prs:[],names,stages),
    meta:task?[id,card.type,card.area].filter(Boolean).join(' · '):card.workspace.label,
  };
  return {view,order:order==null?Infinity:motion==='running'?-order:order};
}

function totalsFor(cards,stages){
  const tasks=cards.filter(c=>c.kind==='task');
  const checked=tasks.filter(c=>c.check).length;
  const urls=new Set(tasks.flatMap(c=>c.prs.unmerged.map(pr=>pr.url)));
  const mergeable=stages.filter(s=>urls.has(s.url)&&s.stage==='mergeable'&&s.read==='ok').length;
  const sessions=cards.length-tasks.length;
  return ['進行中 '+tasks.length+' 件',checked&&'要確認 '+checked+' 件',
    mergeable&&'マージできる PR '+mergeable+' 本',sessions&&'台帳に無いセッション '+sessions].filter(Boolean).join(' · ');
}

/** @param {import('../src/contract.js').Board} board @returns {SessionsView} */
export function sessionsView(board) {
  if(!board.ledger.ok)return {state:'ledger-error',message:'台帳を読めません（'+board.ledger.reason+'）',
    tiles:[],totals:'',chips:[],groups:[],alerts:[]};
  const columns=board.columns.filter(c=>['working','your-turn','external','lost','unlisted'].includes(c.key));
  const names=shortNames(columns.flatMap(c=>c.cards));
  const stages=new Map(board.prStages.map(s=>[s.url,s]));
  const buckets=new Map(motionOrder.map(key=>[key,[]]));
  for(const column of columns)for(const card of column.cards){
    const motion=motionOf(column.key,card.panes,board.herdr);
    buckets.get(motion).push(cardView(card,motion,{board,names,stages}));
  }
  const groups=[],tiles=[];
  const fixed=board.herdr.ok?['running','quiet']:['working-unknown'];
  for(const [key,rows] of buckets){
    const label=labels[key],anchor='g-'+key,count=rows.length;
    if(count)groups.push({key,label,anchor,cards:rows.sort((a,b)=>a.order-b.order).map(r=>r.view)});
    if(key!=='unlisted'&&(count||fixed.includes(key)||['your-turn','external'].includes(key))){
      tiles.push({key,label,count,anchor:count?anchor:null});
    }
  }
  const cards=groups.flatMap(g=>g.cards);
  const chips=cards.map(({anchor,place:label,motion,check,title})=>({anchor,label,motion,check,title}))
    .sort((a,b)=>placeOrder(a.label)-placeOrder(b.label));
  return {state:'ok',message:'',tiles,totals:totalsFor(cards,board.prStages),chips,groups,alerts:board.alerts};
}
