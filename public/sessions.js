import {sessionsView,motionOrder} from './session-view.js';
import {pollSettings} from './pair.js';
import {createPoller} from './poller.js';
import {createRenderGate,nonemptySelection} from './reading.js';

const byId=id=>document.getElementById(id);
const groups=byId('groups'),offline=byId('offline'),connection=byId('connection');
const clock=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const opened=new Set();
const cards=new Map(),sections=new Map();
const groupSlots=new Map(motionOrder.map(key=>[key,element('div')]));
let previous=null,lastTime='',accessDenied=false;

function element(tag,className='',text=''){
  const node=document.createElement(tag);
  node.className=className;
  if(text)node.textContent=text;
  return node;
}

function link(href,text,className=''){
  const node=element('a',className,text);
  node.setAttribute('href',href);
  return node;
}

function tile(t){
  const node=t.anchor?link('#'+t.anchor,'','tile '+t.key):element('div','tile zero');
  node.append(element('strong','',String(t.count)),element('span','',t.label));
  return node;
}

function chip(c){
  const node=link('#'+c.anchor,c.label,'chip '+c.motion);
  const title='場所 '+c.label+' '+c.title+(c.check?' 要確認':'');
  node.setAttribute('title',title);
  node.setAttribute('aria-label',title);
  if(c.check)node.append(element('span','mark','!'));
  return node;
}

function appendReport(article,c){
  const titles=(c.panes??[]).filter(p=>p.title);
  if(!c.now?.text&&!titles.length&&!c.reason)return;
  const report=element('p','report',c.now?.text);
  if(c.now)article.append(element('p','caption',c.now.label),report);
  const button=element('button','expand');
  button.setAttribute('type','button');
  const detail=element('div','detail-text');
  function toggle(open){
    if(open)opened.add(c.anchor);
    else opened.delete(c.anchor);
    button.textContent=open?'たたむ':'全文';
    button.setAttribute('aria-expanded',String(open));
    report.className=open?'report':'report clamped';
    detail.replaceChildren();
    if(open){
      for(const p of titles)detail.append(element('p','',p.label+' · '+p.title));
      if(c.reason)detail.append(element('p','',c.reason));
    }
  }
  button.addEventListener('click',()=>toggle(!opened.has(c.anchor)));
  toggle(opened.has(c.anchor));
  article.append(button,detail);
}

function buildCard(c){
  const article=element('article','session '+c.motion);
  article.setAttribute('id',c.anchor);
  const head=element('div','session-head');
  const elapsed=element('span','elapsed',c.elapsed);
  elapsed.setAttribute('title','最後の報告・台帳の更新から');
  head.append(element('strong','place','場所 '+c.place),element('span','motion',c.motionLabel));
  if(c.check)head.append(element('strong','warning','要確認'));
  head.append(elapsed);
  article.append(head,element('h3','',c.title));
  appendReport(article,c);
  for(const line of c.stops){
    const row=element('p',line.tone==='warn'?'warning':'stop',line.text);
    if(line.link)row.append(link('/','ボードで確認'));
    article.append(row);
  }
  if(c.panes?.length){
    const panes=element('div','dots');
    const labels={working:'動いている',blocked:'確認待ち',stopped:'止まっている',unknown:'不明'};
    for(const p of c.panes){
      const dot=element('span','dot '+p.dot,p.label);
      dot.setAttribute('title',labels[p.dot]);
      dot.setAttribute('aria-label',p.label+' '+labels[p.dot]);
      panes.append(dot);
    }
    article.append(panes);
  }
  for(const pr of c.prs.unmerged){
    const row=element('div','pull');
    row.append(pr.url?link(pr.url,pr.label):element('span','',pr.label),element('span','',pr.stage));
    article.append(row);
  }
  if(c.prs.merged)article.append(element('p','caption','マージ済み '+c.prs.merged+' 本'));
  article.append(element('p','meta',c.meta));
  return {article,elapsed};
}

// 各カードの置き場は固定し、隣のカードまで DOM から外さない。
function updateCard(card){
  const {elapsed,...body}=card;
  const key=JSON.stringify(body);
  let entry=cards.get(card.anchor);
  if(!entry||entry.key!==key){
    const slot=entry?.slot??element('div','slot');
    entry={slot,key,...buildCard(card)};
    slot.replaceChildren(entry.article);
    cards.set(card.anchor,entry);
  }else if(entry.elapsed.textContent!==elapsed){
    entry.elapsed.textContent=elapsed;
  }
  return entry.slot;
}

function updateGroup(group){
  let section=sections.get(group.key);
  if(!section){
    const heading=element('h2');
    heading.setAttribute('id',group.anchor);
    const grid=element('div','sessions-grid'),root=element('section','cluster');
    root.append(heading,grid);
    section={heading,grid,root};
    sections.set(group.key,section);
  }
  const slots=group.cards.map(updateCard);
  const order=JSON.stringify(group.cards.map(c=>c.anchor));
  if(order!==section.order){
    section.heading.textContent=group.label+' '+slots.length+' 件';
    section.grid.replaceChildren(...slots);
    section.order=order;
  }
  return section.root;
}

function render(view){
  const changed=key=>JSON.stringify(previous?.[key])!==JSON.stringify(view[key]);
  if(changed('tiles'))byId('tiles').replaceChildren(...view.tiles.map(tile));
  if(changed('chips'))byId('map').replaceChildren(...view.chips.map(chip));
  if(changed('alerts'))byId('alerts').replaceChildren(...view.alerts.map(a=>element('p','alert '+a.level,a.message)));
  if(changed('totals'))byId('totals').textContent=view.totals;
  if(!view.groups.length){
    groups.textContent=view.state==='ok'?'進行中のタスクはありません':view.message;
  }else if(!previous?.groups.length){
    groups.replaceChildren(...groupSlots.values());
  }
  for(const [key,slot] of groupSlots){
    const group=view.groups.find(g=>g.key===key);
    if(group){
      const existing=sections.has(key);
      const root=updateGroup(group);
      if(!existing)slot.append(root);
    }else if(sections.delete(key))slot.replaceChildren();
  }
  const visible=new Set(view.chips.map(c=>c.anchor));
  for(const anchor of cards.keys())if(!visible.has(anchor)){
    cards.delete(anchor);
    opened.delete(anchor);
  }
  previous=view;
}

const gate=createRenderGate({render,selected:()=>{
  const selection=window.getSelection();
  return !accessDenied&&nonemptySelection(selection)&&groups.contains(selection.anchorNode);
}});
document.addEventListener('selectionchange',()=>gate.flush());

function denyAccess(message){
  accessDenied=true;
  poller.pause();
  // 保留中の描画も空の表示で置き換える。
  gate.update({tiles:[],chips:[],groups:[],alerts:[],totals:'',message:'',state:'access-denied'});
  previous=null;
  lastTime='';
  byId('main').className='';
  connection.textContent='';
  offline.textContent=message;
  offline.append(link('/','ボードへ戻る'));
}

const poller=createPoller({
  ...pollSettings(window.location.hostname),
  async fetchBoard(signal){
    const response=await fetch('/api/board',{signal,cache:'no-store'});
    if(response.status===403&&!signal.aborted){
      denyAccess('このページを見る権限がありません');
    }else if(response.status===401){
      const body=await response.json();
      if(!signal.aborted&&body.code==='pair_required')denyAccess('このブラウザは登録されていません。ボードで登録してください');
    }
    if(!response.ok)throw Error('HTTP '+response.status);
    return response.json();
  },
  onData(board){
    gate.update(sessionsView(board));
    lastTime=clock.format(new Date());
    connection.textContent=lastTime+' に取得';
    offline.textContent='';
    byId('main').className='';
  },
  onError(){
    byId('main').className=lastTime?'stale':'';
    offline.textContent=lastTime?'取得できません。最後に取れたのは '+lastTime:'ボードに接続できません';
  },
});
function resume(){
  if(!document.hidden&&!accessDenied)void poller.resume();
}
document.addEventListener('visibilitychange',()=>document.hidden?poller.pause():resume());
window.addEventListener('pagehide',poller.pause);
window.addEventListener('pageshow',resume);
resume();
