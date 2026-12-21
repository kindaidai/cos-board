import {prStageView} from './pr-view.js';

/** @typedef {'running'|'quiet'|'working-unknown'|'your-turn'|'external'|'resident'|'lost'|'unlisted'} Motion */
/** @typedef {{dot:'working'|'blocked'|'stopped'|'unknown',label:string,title:string}} PaneDot */
/** @typedef {{label:string,url:string|null,stage:string}} PrItem */
/** @typedef {{text:string,tone:'plain'|'warn',link:boolean}} StopLine */
/** @typedef {{tone:'you'|'claude'|'claude-quiet'|'unknown'|'external'|'resident'|'lost'|'none',label:string,check:boolean}} TurnChip */
/** @typedef {{pips:('merged'|'mergeable'|'open'|'closed')[],merged:number,total:number,unmerged:PrItem[]}} PrProgress */
/** @typedef {{anchor:string,kind:'task'|'session',id:string,place:string,title:string,motion:Motion,chip:TurnChip,time:string,
 *   now:{label:string,text:string}|null,prs:PrProgress,stops:StopLine[],reason:string,panes:PaneDot[]|null,meta:string}} RowView */
/** @typedef {{state:'ok'|'ledger-error',message:string,summary:string,rows:RowView[],sessions:RowView[],alerts:{level:string,message:string}[]}} SessionsView */

const chips={
  running:['claude','Claude 作業中'],quiet:['claude-quiet','Claude の番 · 停止'],
  'working-unknown':['unknown','Claude の番（動きは不明）'],'your-turn':['you','あなた'],
  external:['external','外部待ち'],resident:['resident','常駐 · 見張り中'],lost:['lost','迷子'],unlisted:['none','台帳に無い'],
};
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
  if(minutes<60)return minutes+' 分';
  if(minutes>=1440)return Math.floor(minutes/1440)+' 日';
  return Math.floor(minutes/60)+' 時間'+(minutes%60?' '+minutes%60+' 分':'');
}

function latest({latestReport:report,latestNote:note,nextAction}){
  let item=report??note;
  if(note&&report){
    const diff=Date.parse(note.at)-Date.parse(report.at);
    if(diff>0||(diff===0&&note.seq>report.seq))item=note;
  }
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
  const unmerged=[],pips=[];
  let merged=0;
  for(const {label,url} of prs){
    const stage=stages.get(url);
    if(stage?.stage==='merged'){
      pips.push('merged');
      merged++;
      continue;
    }
    const ready=stage?.stage==='mergeable'&&stage.read==='ok';
    pips.push(ready?'mergeable':stage?.stage==='closed'?'closed':'open');
    const repo=label.split('#')[0];
    unmerged.push({label:names.get(repo)+label.slice(repo.length),
      url:url.startsWith('https://github.com/')?url:null,stage:prStageView(stage)?.headline??''});
  }
  return {unmerged,merged,pips,total:prs.length};
}

function waiting(card,turns){
  const task=card.kind==='task';
  const matches=turns.filter(t=>task?t.taskId===card.id:t.taskId===null&&t.workspace?.id===card.workspace.id);
  matches.sort((a,b)=>(timestamp(a.since)??Infinity)-(timestamp(b.since)??Infinity));
  const first=matches[0];
  const target=task?null:first?.label||first?.paneId;
  const text=first?'あなたの番 '+matches.length+' 件: '+(target?'【'+target+'】':'')+first.summary:'あなたの返事を待っています';
  return {count:matches.length,since:timestamp(first?.since),line:{text:text+(task?'':'。この pane で直接答えます'),tone:'plain',link:task}};
}

function cardView(card,motion,{board,names,stages}){
  const task=card.kind==='task';
  const id=task?card.id:card.workspace.id;
  const updated=task?timestamp(card.updatedAt):null;
  const messages=task?new Set([card.needsCheck,card.askError,
    ...(board.checks??[]).filter(row=>row.id===id).map(row=>row.message)].filter(m=>m?.trim())):new Set();
  const stops=[];
  const [tone,label]=chips[motion];
  const sleeping=task&&card.rule==='5b';
  const chip={tone,label:sleeping?'常駐 · 眠り中':label,check:messages.size>0};
  const now=Date.parse(board.generatedAt);
  let time='';
  if(motion==='your-turn'){
    const {since,count,line}=waiting(card,board.turns);
    if(count)chip.label+=' '+count+' 件';
    if(since!==null)time='待ち '+elapsed(now,since);
    stops.push(line);
  }else if(updated!==null)time='更新 '+elapsed(now,updated)+'前';
  if(motion==='quiet')stops.push({text:'pane は全部止まっています。裏の処理か、次のきっかけを待っています',tone:'plain',link:false});
  if(motion==='working-unknown')stops.push({text:'pane の動きを確かめられません',tone:'plain',link:false});
  for(const text of messages)stops.push({text,tone:'warn',link:false});
  return {
    anchor:'s-'+card.kind+'-'+id,kind:card.kind,id,motion,chip,time,
    place:sleeping?'閉':placeOf(card.workspace,board.herdr),
    title:task?card.title||id:card.isCos?'CoS':card.workspace.label,
    now:task?latest(card):null,
    stops,reason:task?card.reason:'',
    panes:board.herdr.ok?card.panes.map(p=>paneDot(p,names)):null,
    prs:pullRequests(task?card.prs:[],names,stages),
    meta:task?[id,card.type,card.area].filter(Boolean).join(' · '):card.workspace.label,
  };
}

function summary(rows,sessions,herdr){
  const count=motion=>rows.filter(row=>row.motion===motion).length;
  const moving=count('running'),resident=count('resident'),lost=count('lost');
  const claude=moving+count('quiet')+count('working-unknown');
  const activity=herdr.ok?'動いている '+moving:'動きは不明';
  return ['進行中 '+rows.length+' 件','あなたの番 '+count('your-turn'),
    'Claude の番 '+claude+'（'+activity+'）· 外部待ち '+count('external'),
    resident&&'常駐 '+resident,lost&&'迷子 '+lost,sessions.length&&'台帳に無いセッション '+sessions.length].filter(Boolean).join(' · ');
}

const byPlace=(a,b)=>placeOrder(a.place)-placeOrder(b.place)||a.id.localeCompare(b.id,'en');

/** @param {import('../src/contract.js').Board} board @returns {SessionsView} */
export function sessionsView(board){
  if(!board.ledger.ok)return {state:'ledger-error',message:'台帳を読めません（'+board.ledger.reason+'）',
    summary:'',rows:[],sessions:[],alerts:[]};
  const columns=board.columns.filter(c=>['working','your-turn','external','resident','lost','unlisted'].includes(c.key));
  const names=shortNames(columns.flatMap(c=>c.cards));
  const stages=new Map(board.prStages.map(s=>[s.url,s]));
  const rows=[],sessions=[];
  for(const column of columns)for(const card of column.cards){
    const motion=motionOf(column.key,card.panes,board.herdr);
    const target=card.kind==='task'?rows:sessions;
    target.push(cardView(card,motion,{board,names,stages}));
  }
  return {state:'ok',message:'',summary:summary(rows,sessions,board.herdr),
    rows:rows.sort(byPlace),sessions:sessions.sort(byPlace),alerts:board.alerts};
}
