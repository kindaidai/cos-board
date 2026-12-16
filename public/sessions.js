import {sessionsView} from './session-view.js';
import {axisView,bandView} from './timeline-view.js';
import {pollSettings} from './pair.js';
import {createPoller} from './poller.js';
import {nonemptySelection} from './reading.js';

const byId=id=>document.getElementById(id);
const rows=byId('rows'),extra=byId('extra'),offline=byId('offline'),connection=byId('connection');
const clock=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const media=window.matchMedia('(max-width: 700px)');
const opened=new Set(),entries=new Map();
let view=null,timeline=null,revision=0,windowHours=media.matches?6:12;
let tasks=new Map(),bands=new Map(),bandVersion='',missing=null;
let pending=false,denied=false,historyFailed=false,lastTime='',boardFailed=false;

function element(tag,className='',text=''){
  const node=document.createElement(tag);
  node.className=className;
  if(text)node.textContent=text;
  return node;
}

function setText(node,text){
  if(node.textContent!==text)node.textContent=text;
}

function link(href,text){
  const node=element('a','',text);
  node.setAttribute('href',href);
  return node;
}

// 表示に使った値だけを枠ごとに比較する。
const keys=new WeakMap();
function update(node,value,build){
  const key=JSON.stringify(value);
  if(keys.get(node)===key)return;
  node.replaceChildren(...build());
  keys.set(node,key);
}

function svgElement(tag,attrs){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [name,value] of Object.entries(attrs))node.setAttribute(name,String(value));
  return node;
}

function graph(minutes,totals){
  return svgElement('svg',{viewBox:'0 0 '+minutes+' 16',preserveAspectRatio:'none',role:'img','aria-label':totals});
}

function bandNodes(band){
  const {minutes,rects,ticks,hourLines,totals,state,message,notes}=band;
  const nodes=notes.map(note=>element('small','warning',note));
  if(state!=='ok')return [element('span','',message),...nodes];
  const svg=graph(minutes,totals);
  for(const {x,w,state} of rects){
    svg.append(svgElement('rect',{x,y:4,width:w,height:12,class:'band-'+state}));
  }
  for(const x of hourLines)svg.append(svgElement('line',{x1:x,x2:x,y1:4,y2:16,class:'hour'}));
  for(const {x,kind} of ticks){
    svg.append(svgElement('line',{x1:x,x2:x,y1:0,y2:4,class:kind==='report'?'tick':'tick-'+kind}));
  }
  return [...nodes,svg];
}

function breakdown({shares,totals}){
  if(!totals)return [];
  const text=element('p','',totals);
  const minutes=shares.reduce((sum,s)=>sum+s.minutes,0);
  if(!minutes)return [text];
  const svg=graph(minutes,totals);
  let x=0;
  for(const share of shares){
    svg.append(svgElement('rect',{x,y:0,width:share.minutes,height:16,class:'band-'+share.state}));
    x+=share.minutes;
  }
  return [text,svg];
}

function turn({chip,time},elapsed=element('span','elapsed',time)){
  const node=element('div','turn');
  node.append(element('strong','badge-turn '+chip.tone,chip.label),elapsed);
  if(chip.check)node.append(element('strong','warning','要確認'));
  return node;
}

function contextNodes(row){
  const nodes=[];
  for(const stop of row.stops){
    const line=element('p',stop.tone==='warn'?'warning':'stop',stop.text);
    if(stop.link)line.append(link('/','ボードで答える'));
    nodes.push(line);
  }
  if(row.panes?.length){
    const dots=element('div','dots');
    const labels={working:'動いている',blocked:'確認待ち',stopped:'止まっている',unknown:'不明'};
    for(const pane of row.panes){
      const dot=element('span','dot '+pane.dot,pane.label);
      dot.setAttribute('aria-label',pane.label+' '+labels[pane.dot]);
      dot.setAttribute('title',labels[pane.dot]+' '+pane.title);
      if(pane.title)dot.append(element('span','pane-title',' · '+pane.title));
      dots.append(dot);
    }
    nodes.push(dots);
  }
  if(row.prs.unmerged.length)nodes.push(element('strong','','マージ済み以外の PR'));
  for(const pr of row.prs.unmerged){
    const line=element('div','pull');
    line.append(pr.url?link(pr.url,pr.label):element('span','',pr.label),element('span','',pr.stage));
    nodes.push(line);
  }
  if(row.reason)nodes.push(element('p','',row.reason));
  if(row.kind==='task')nodes.push(element('small','',row.meta));
  return nodes;
}

function eventNodes({events,eventsMessage}){
  if(!events.length)return [element('p','',eventsMessage)];
  return events.map(event=>{
    const item=element('div','event '+event.state);
    item.append(element('time','',event.time),element('strong','',event.stateLabel),element('span','',event.text));
    return item;
  });
}

function detailParts(){
  const root=element('div','detail'),shares=element('div','shares');
  const context=element('div','context'),events=element('div','events');
  root.append(shares,context,events);
  return {root,shares,context,events};
}

function updateDetail(entry){
  const {row,band,button}=entry;
  const open=opened.has(row.anchor);
  if(open!==entry.open){
    button.setAttribute('aria-expanded',String(open));
    button.textContent=open?'たたむ':'履歴';
    entry.open=open;
    entry.detail=open?detailParts():null;
    entry.slot.replaceChildren(...(open?[entry.detail.root]:[]));
  }
  if(!open)return;
  const {shares,context,events}=entry.detail;
  update(context,[row.stops,row.panes,row.prs.unmerged,row.reason,row.meta],()=>contextNodes(row));
  if(entry.detail.band===band)return;
  update(shares,[band.shares,band.totals],()=>breakdown(band));
  update(events,[band.events,band.eventsMessage],()=>eventNodes(band));
  entry.detail.band=band;
}

function createEntry(anchor){
  const root=element('article','task-row'),head=element('div','row-head');
  const strip=element('div','band'),slot=element('div','detail-slot');
  const button=element('button','history');
  button.setAttribute('type','button');
  root.setAttribute('id',anchor);
  root.append(head,strip,slot);
  const entry={root,head,strip,slot,button};
  button.addEventListener('click',()=>{
    if(denied)return;
    if(opened.has(anchor))opened.delete(anchor);
    else opened.add(anchor);
    updateDetail(entry);
  });
  entries.set(anchor,entry);
  return entry;
}

function updateRow(row){
  const entry=entries.get(row.anchor)??createEntry(row.anchor);
  entry.row=row;
  const {place,title,now,chip,prs}=row;
  update(entry.head,[place,title,now,chip,prs.pips],()=>{
    entry.elapsed=element('span','elapsed');
    const badge=turn(row,entry.elapsed);
    const progress=element('div','progress');
    if(prs.total){
      const pips=element('div','pips');
      for(const state of prs.pips)pips.append(element('span','pip '+state));
      progress.append(pips,element('span','',prs.merged+' / '+prs.total));
      progress.setAttribute('aria-label','マージ済み '+prs.merged+' / '+prs.total);
    }
    const report=element('p','latest',now?now.label+' · '+now.text:'');
    return [element('strong','place',place),element('h2','',title),report,badge,progress,entry.button];
  });
  setText(entry.elapsed,row.time);
  const band=bands.get(row.id)??missing;
  if(entry.band!==band){
    entry.band=band;
    update(entry.strip,[band.minutes,band.rects,band.ticks,band.hourLines,band.totals,band.message,band.notes],()=>bandNodes(band));
  }
  updateDetail(entry);
  return entry.root;
}

function extraNodes(sessions){
  if(!sessions.length)return [];
  return [element('h2','','台帳に無いセッション'),...sessions.map(row=>{
    const line=element('div','extra-row');
    line.setAttribute('id',row.anchor);
    line.append(element('strong','place',row.place),element('strong','',row.title),turn(row),...contextNodes(row));
    return line;
  })];
}

function refreshBands(){
  const version=revision+'/'+windowHours;
  if(version===bandVersion)return;
  const range={generatedAt:timeline?.generatedAt,windowHours};
  missing=bandView(undefined,range);
  bands=new Map();
  for(const [id,task] of tasks)bands.set(id,bandView(task,range));
  const axis=timeline?axisView(range):null;
  update(byId('axis'),axis,()=>{
    if(!axis)return [];
    const track=element('div','axis-track');
    for(const {x,text} of axis.labels){
      const label=element('span','',text);
      label.style.setProperty('left',100*x/axis.minutes+'%');
      track.append(label);
    }
    return [track];
  });
  bandVersion=version;
}

function selected(){
  const s=window.getSelection();
  return nonemptySelection(s)&&[s.anchorNode,s.focusNode].some(n=>n&&(rows.contains(n)||extra.contains(n)));
}

function render(){
  if(denied)return;
  pending=selected();
  if(pending)return;
  const main=byId('main');
  const stale=boardFailed&&lastTime?'stale':'';
  if(main.className!==stale)main.className=stale;
  setText(connection,lastTime?lastTime+' に取得':'');
  setText(offline,boardFailed?(lastTime?'取得できません。最後に取れたのは '+lastTime:'ボードに接続できません'):'');
  if(!view)return;
  const ok=view.state==='ok';
  if(ok)refreshBands();
  else{
    update(byId('axis'),null,()=>[]);
    bandVersion='';
  }
  const status=ok&&historyFailed&&timeline?'履歴は '+clock.format(new Date(timeline.generatedAt))+' 時点（更新できていません）':'';
  setText(byId('timeline-status'),status);
  setText(byId('summary-line'),view.summary);
  update(byId('alerts'),view.alerts,()=>view.alerts.map(a=>element('p','alert '+a.level,a.message)));
  update(extra,view.sessions,()=>extraNodes(view.sessions));
  const anchors=new Set(view.rows.map(row=>row.anchor));
  for(const anchor of entries.keys())if(!anchors.has(anchor)){
    entries.delete(anchor);
    opened.delete(anchor);
  }
  const message=view.message||(!anchors.size&&!view.sessions.length?'進行中のタスクはありません':'');
  const nodes=view.rows.map(updateRow);
  update(rows,[message,...anchors],()=>message?[element('p','',message)]:nodes);
}

function pause(){
  boardPoller.pause();
  historyPoller.pause();
}

function denyAccess(message){
  denied=true;
  pause();
  view=timeline=missing=null;
  tasks.clear();
  bands.clear();
  entries.clear();
  opened.clear();
  pending=false;
  lastTime='';
  byId('main').className='';
  for(const id of ['connection','alerts','summary-line','legend','timeline-status','axis','rows','extra']){
    const node=byId(id);
    keys.delete(node);
    node.replaceChildren();
  }
  offline.textContent=message;
  offline.append(link('/','ボードへ戻る'));
}

async function read(path,signal){
  const response=await fetch(path,{signal,cache:'no-store'});
  if(response.status===403&&!signal.aborted)denyAccess('このページを見る権限がありません');
  if(response.status===401){
    const body=await response.json();
    if(!signal.aborted&&body.code==='pair_required')denyAccess('このブラウザは登録されていません。ボードで登録してください');
  }
  if(!response.ok)throw Error('HTTP '+response.status);
  const data=await response.json();
  signal.throwIfAborted();
  return data;
}

const settings=pollSettings(window.location.hostname);
const boardPoller=createPoller({
  ...settings,fetchBoard:signal=>read('/api/board',signal),
  onData(board){
    view=sessionsView(board);
    lastTime=clock.format(new Date());
    boardFailed=false;
    render();
  },
  onError(){boardFailed=true;render();},
});
const historyPoller=createPoller({
  timeout:settings.timeout,interval:settings.remote?30000:15000,
  fetchBoard:signal=>read('/api/timeline?hours=12',signal),
  onData(data){
    tasks=new Map(data.tasks.map(task=>[task.id,task]));
    timeline=data;
    revision++;
    historyFailed=false;
    render();
  },
  onError(){historyFailed=true;render();},
});

function resume(){
  if(document.hidden||denied)return;
  void boardPoller.resume();
  void historyPoller.resume();
}
media.addEventListener('change',()=>{
  if(denied)return;
  windowHours=media.matches?6:12;
  render();
});
document.addEventListener('selectionchange',()=>{if(pending)render();});
document.addEventListener('visibilitychange',()=>document.hidden?pause():resume());
window.addEventListener('pagehide',pause);
window.addEventListener('pageshow',resume);
resume();
