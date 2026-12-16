import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';

class Element {
  constructor(tag){
    this.tagName=tag;
    this.style={setProperty:(name,value)=>{this.style[name]=value;}};
    this.children=[];
    this.listeners={};
    this.detached=0;
    this.replacements=0;
    this.value='';
  }
  get textContent(){return this.value+this.children.map(c=>c.textContent).join('');}
  set textContent(text){this.replaceChildren();this.value=text;}
  contains(node){return node===this||this.children.some(c=>c.contains(node));}
  removeChild(child){
    this.children.splice(this.children.indexOf(child),1);
    child.parent=null;
    for(const n of all(child))n.detached++;
  }
  append(...nodes){
    for(const n of nodes){
      n.parent?.removeChild(n);
      n.parent=this;
      this.children.push(n);
    }
  }
  replaceChildren(...nodes){
    this.replacements++;
    for(const c of [...this.children])this.removeChild(c);
    this.value='';
    this.append(...nodes);
  }
  setAttribute(name,value){this[name==='style'?'styleAttribute':name]=String(value);}
  addEventListener(name,fn){this.listeners[name]=fn;}
}
const all=n=>[n,...n.children.flatMap(all)];
const find=(n,tag)=>all(n).find(c=>c.tagName===tag);
const attack='<img src=x onerror=alert(1)>';
const task=id=>({kind:'task',id,title:'題'+id,workspace:{id:'w1',number:1,present:true},updatedAt:'2026-01-01T00:00:00Z',
  nextAction:attack,reason:'理由',prs:[],panes:[{status:'working',agent:'claude',repo:'demo',title:'端末'}]});
const data=()=>({generatedAt:'2026-01-01T00:59:00Z',ledger:{ok:true},herdr:{ok:true},prStages:[],turns:[],
  alerts:[{level:'warn',message:'警告'}],columns:[{key:'working',cards:[task('A'),task('B')]}]});
let serial=0;
const boardPath='/api/board',historyPath='/api/timeline?hours=12';
const recent='2026-01-01T00:30:00Z',older='2025-12-31T16:00:00Z';
const history=()=>({generatedAt:'2026-01-01T00:59:00Z',hours:12,tasks:[
  {id:'A',reports:'ok',segments:[{from:older,to:recent,state:'claude'}],marks:[{at:recent,kind:'done'}],
    events:[{at:recent,state:'done',text:attack},{at:older,state:'note',text:'旧報'}]},
]});
const byClass=(root,cls)=>all(root).find(n=>n.className?.split(' ').includes(cls));
const success=value=>({ok:true,status:200,json:async()=>structuredClone(value)});

async function fixture(t,{remote=false,boardStatus=200,timelineStatus=200}={}){
  const nodes=Object.fromEntries('main connection rows extra summary-line legend axis timeline-status alerts offline'.split(' ').map(id=>[id,new Element('div')]));
  const doc=new Element('document'),win=new Element('window'),media=new Element('media');
  const timers=new Set(),requests=[],holds=new Map(),b=data(),timeline=history();
  b.columns[0].cards[0].prs=[{label:'demo#1',url:'https://github.com/example/demo/pull/1'}];
  b.columns.push({key:'unlisted',cards:[{kind:'session',workspace:{id:'w',number:2,label:'台帳外'},panes:task('X').panes}]});
  const status={[boardPath]:boardStatus,[historyPath]:timelineStatus};
  let selection=null;
  media.matches=false;
  globalThis.document=Object.assign(doc,{
    getElementById(id){assert.ok(nodes[id],id);return nodes[id];},
    createElement:tag=>new Element(tag),hidden:false,
    createElementNS:(namespace,tag)=>Object.assign(new Element(tag),{namespace}),
  });
  globalThis.window=Object.assign(win,{location:{hostname:remote?'example.ts.net':'localhost'},
    getSelection:()=>selection,matchMedia:()=>media});
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const timer={fn,ms};timers.add(timer);return timer;});
  t.mock.method(globalThis,'clearTimeout',timer=>timers.delete(timer));
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    requests.push({path,options});
    if(holds.has(path)){
      const pending=holds.get(path);
      holds.delete(path);
      return pending;
    }
    if(status[path]===200)return success(path===boardPath?b:timeline);
    return {ok:false,status:status[path],json:async()=>({code:'pair_required'})};
  });
  await import('../public/sessions.js?test='+(++serial));
  await tick();
  return {nodes,b,timeline,requests,timers,doc,win,row:(id='A')=>all(nodes.rows).find(n=>n.id==='s-task-'+id),
    async poll(path=boardPath,code=200){
      status[path]=code;
      const interval=path===boardPath?(remote?10000:1000):(remote?30000:15000);
      const timer=[...timers].find(timer=>timer.ms===interval);
      assert.ok(timer,'次の取得が予約されている '+path);
      timers.delete(timer);
      timer.fn();
      await tick();
    },
    select(anchorNode,focusNode=anchorNode){
      selection=anchorNode?{anchorNode,focusNode,isCollapsed:false,toString:()=> '選択'}:null;
      doc.listeners.selectionchange();
    },
    resize(matches){media.matches=matches;media.listeners.change(media);},
    delay(path){
      const {promise,resolve}=Promise.withResolvers();
      holds.set(path,promise);
      return resolve;
    },
  };
}

for(const remote of [false,true])test('2本の読み取り間隔と配布された行・帯 remote='+remote,async t=>{
  const {nodes,requests,timers,row}=await fixture(t,{remote});
  assert.deepEqual(requests.map(r=>r.path).sort(),[boardPath,historyPath]);
  assert.deepEqual([...timers].map(timer=>timer.ms).sort((a,b)=>a-b),remote?[10000,30000]:[1000,15000]);
  for(const {options} of requests){
    assert.equal(options.method??'GET','GET');
    assert.equal(options.cache,'no-store');
    assert.equal(new Headers(options.headers).has('X-CoS-Board-Token'),false);
  }
  assert.match(nodes['summary-line'].textContent,/進行中 2 件/);
  assert.match(row().textContent,/Claude 作業中/);
  assert.ok(byClass(row(),'pip'));
  assert.match(nodes.extra.textContent,/台帳外/);
  assert.ok(!find(nodes.extra,'button'));
  assert.match(nodes.axis.textContent,/08:00/);
  const svg=find(row(),'svg');
  assert.equal(svg.namespace,'http://www.w3.org/2000/svg');
  assert.equal(svg.viewBox,'0 0 720 16');
  assert.equal(svg.role,'img');
  assert.match(svg['aria-label'],/Claude の番/);
  assert.equal(svg.children[0].class,'band-claude');
  assert.equal(svg.children[1].class,'hour');
  assert.equal(svg.children.at(-1).class,'tick-done');
  for(const n of svg.children){
    assert.ok(n.class);
    assert.equal(n.fill,undefined);
    assert.equal(n.styleAttribute,undefined);
  }
  find(row(),'button').listeners.click();
  assert.ok(byClass(row(),'events').textContent.includes(attack));
  assert.equal(find(row(),'img'),undefined);
  assert.match(row().textContent,/マージ済み以外の PR/);
});

test('同一・時間・隣の更新で行を外さず、帯と内訳が変わっても本文を保つ',async t=>{
  const {nodes,row,poll,b,timeline}=await fixture(t);
  const first=row(),button=find(first,'button'),svg=find(first,'svg');
  button.listeners.click();
  const events=byClass(first,'events').children[0];
  const counts=all(nodes.rows).map(n=>n.replacements);
  await poll();
  await poll(historyPath);
  assert.deepEqual(all(nodes.rows).map(n=>n.replacements),counts);
  assert.match(first.textContent,/更新 59 分前/);
  b.generatedAt='2026-01-01T01:00:00Z';
  await poll();
  assert.match(first.textContent,/更新 1 時間前/);
  b.columns[0].cards[1].title='別の題';
  await poll();
  assert.equal(find(first,'svg'),svg);
  timeline.tasks[0].marks=[];
  await poll(historyPath);
  assert.notEqual(find(first,'svg'),svg);
  assert.equal(byClass(first,'events').children[0],events);
  timeline.tasks[0].segments[0].to=b.generatedAt;
  await poll(historyPath);
  assert.equal(byClass(first,'events').children[0],events);
  assert.equal(find(first,'button'),button);
  assert.equal(first.detached,0);
  assert.equal(row(),first);
  b.columns[0].key='your-turn';
  await poll();
  assert.equal(row(),first);
  assert.equal(first.detached,0);
  assert.equal(find(first,'button')['aria-expanded'],'true');
  assert.equal(find(first,'a').href,'/');
  assert.match(first.textContent,/ボードで答える/);
  find(first,'button').listeners.click();
  assert.doesNotMatch(first.textContent,/理由/);
});

test('報告を読めなくても問いの帯と警告を一緒に表示する',async t=>{
  const {row,timeline,poll}=await fixture(t);
  Object.assign(timeline.tasks[0],{reports:'unreadable',marks:[],events:[],
    segments:[{from:recent,to:timeline.generatedAt,state:'you'}]});
  await poll(historyPath);
  const strip=byClass(row(),'band');
  assert.equal(find(strip,'rect')?.class,'band-you');
  assert.equal(strip.children[0].textContent,'報告の記録を読めません');
  assert.equal(strip.children[0].className,'warning');
  find(row(),'button').listeners.click();
  assert.equal(byClass(row(),'events').textContent,'報告の記録を読めません');
});

test('消えた行は開いた状態を忘れる',async t=>{
  const {b,row,poll}=await fixture(t);
  find(row(),'button').listeners.click();
  const card=b.columns[0].cards.shift();
  await poll();
  assert.equal(row(),undefined);
  b.columns[0].cards.push(card);
  await poll();
  assert.equal(find(row(),'button')['aria-expanded'],'false');
});

for(const target of ['rows','focus','extra'])test('61秒選択しても描かず解除時に最新の窓・履歴・題を一度だけ描く '+target,async t=>{
  let time=0;
  t.mock.method(Date,'now',()=>time);
  const {b,row,poll,timeline,resize,select,nodes}=await fixture(t);
  find(row(),'button').listeners.click();
  const svg=find(row(),'svg'),events=byClass(row(),'events');
  assert.match(events.textContent,/旧報/);
  const count=events.replacements;
  if(target==='focus')select(nodes.main,row());
  else select(nodes[target]);
  for(const title of ['途中','最新']){
    b.columns[0].cards[0].title=title;
    timeline.tasks[0].events[0].text=title+'の報告';
    await poll();
    await poll(historyPath);
    resize(title==='最新');
    time+=61000;
    assert.match(row().textContent,/題A/);
    assert.equal(find(row(),'svg'),svg);
    assert.equal(events.replacements,count);
  }
  select(null);
  select(null);
  assert.equal(find(row(),'svg').viewBox,'0 0 360 16');
  assert.match(row().textContent,/最新の報告/);
  assert.doesNotMatch(row().textContent,/旧報/);
  assert.equal(events.replacements,count+1);
  assert.equal(find(row(),'button')['aria-expanded'],'true');
});

test('履歴が初回失敗・復帰・再失敗した場合の時点表示と保持',async t=>{
  const {nodes,row,poll}=await fixture(t,{timelineStatus:503});
  assert.match(row().textContent,/履歴を取れません/);
  assert.notEqual(nodes.main.className,'stale');
  find(row(),'button').listeners.click();
  await poll(historyPath);
  const svg=find(row(),'svg'),axis=nodes.axis.children[0];
  assert.ok(svg);
  assert.match(row().textContent,/旧報/);
  for(let i=0;i<2;i++)await poll(historyPath,500);
  assert.equal(find(row(),'svg'),svg);
  assert.equal(nodes.axis.children[0],axis);
  assert.equal(nodes['timeline-status'].textContent,'履歴は 09:59:00 時点（更新できていません）');
  assert.notEqual(nodes.main.className,'stale');
  await poll(historyPath);
  assert.equal(nodes['timeline-status'].textContent,'');
});

for(const path of [boardPath,historyPath]){
  for(const code of [401,403])test(path+' '+code+' は選択中も即座に消し、遅延200・幅変更・再表示で復活しない',async t=>{
    const {row,select,poll,delay,resize,nodes,requests,doc,win,timers,b,timeline}=await fixture(t,{remote:true});
    select(row());
    b.columns[0].cards[0].title='保留';
    await poll();
    const other=path===boardPath?historyPath:boardPath;
    const resolve=delay(other);
    await poll(other);
    await poll(path,code);
    assert.equal(nodes.rows.textContent,'');
    const count=requests.length;
    resize(true);
    resolve(success(other===boardPath?b:timeline));
    await tick();
    select(null);
    win.listeners.pageshow();
    doc.listeners.visibilitychange();
    await tick();
    for(const id of ['rows','extra','alerts','connection','axis','summary-line','timeline-status'])assert.equal(nodes[id].textContent,'');
    assert.match(nodes.offline.textContent,code===401?/登録されていません/:/権限がありません/);
    assert.equal(find(nodes.offline,'a').href,'/');
    assert.equal(requests.length,count);
    assert.equal(timers.size,0);
  });

  test(path+' 非表示前の401の JSON が遅れても拒否しない',async t=>{
    const {delay,poll,doc,row,requests}=await fixture(t);
    const body=Promise.withResolvers(),resolve=delay(path);
    await poll(path);
    resolve({status:401,ok:false,json:()=>body.promise});
    await tick();
    doc.hidden=true;
    doc.listeners.visibilitychange();
    assert.ok(requests.at(-1).options.signal.aborted);
    doc.hidden=false;
    doc.listeners.visibilitychange();
    await tick();
    body.resolve({code:'pair_required'});
    await tick();
    assert.ok(row());
    await poll(path);
  });
}

test('board の初回失敗、復帰、再失敗時の保持と再復帰',async t=>{
  const {nodes,poll,row}=await fixture(t,{boardStatus:503});
  assert.equal(nodes.offline.textContent,'ボードに接続できません');
  await poll();
  const first=row();
  assert.match(nodes.connection.textContent,/\d\d:\d\d:\d\d に取得/);
  await poll(boardPath,500);
  assert.equal(row(),first);
  assert.match(nodes.main.className,/stale/);
  assert.ok(nodes.offline.textContent.includes('最後に取れたのは '+nodes.connection.textContent.slice(0,8)));
  await poll();
  assert.equal(nodes.offline.textContent,'');
  assert.doesNotMatch(nodes.main.className,/stale/);
});

test('台帳エラー時に案内以外を消し、復帰と0件を描く',async t=>{
  const {nodes,b,poll,row}=await fixture(t);
  b.ledger={ok:false,reason:'欠損'};
  await poll();
  assert.equal(nodes.rows.textContent,'台帳を読めません（欠損）');
  for(const id of ['alerts','summary-line','axis','timeline-status','extra'])assert.equal(nodes[id].textContent,'');
  b.ledger={ok:true};
  await poll();
  assert.ok(row());
  assert.match(nodes.alerts.textContent,/警告/);
  b.columns=[];
  await poll();
  assert.equal(nodes.rows.textContent,'進行中のタスクはありません');
});
