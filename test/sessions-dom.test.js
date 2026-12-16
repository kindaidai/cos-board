import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';

class Element {
  constructor(tag){
    this.tagName=tag;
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
  setAttribute(name,value){this[name]=String(value);}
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
async function fixture(t,initial=200,remote=false){
  const nodes=Object.fromEntries('main connection groups tiles totals map alerts offline'.split(' ').map(id=>[id,new Element('div')]));
  const doc=new Element('document'),win=new Element('window'),timers=new Set(),requests=[];
  const b=data();
  let selection=null,status=initial,hold;
  globalThis.document=Object.assign(doc,{getElementById:id=>nodes[id],createElement:tag=>new Element(tag),hidden:false});
  globalThis.window=Object.assign(win,{location:{hostname:remote?'example.ts.net':'localhost'},getSelection:()=>selection});
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const timer={fn,ms};timers.add(timer);return timer;});
  t.mock.method(globalThis,'clearTimeout',timer=>timers.delete(timer));
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    requests.push({path,options});
    if(hold){const pending=hold;hold=null;return pending;}
    return {ok:status===200,status,json:async()=>status===401?{code:'pair_required'}:structuredClone(b)};
  });
  await import('../public/sessions.js?test='+(++serial));
  await tick();
  return {nodes,b,requests,timers,doc,win,card:(id='A')=>all(nodes.groups).find(n=>n.id==='s-task-'+id),
    async poll(code=200){
      status=code;
      const timer=[...timers].find(timer=>timer.ms===(remote?10000:1000));
      assert.ok(timer,'次の取得が予約されている');
      timers.delete(timer);
      timer.fn();
      await tick();
    },
    select(node){
      selection=node?{anchorNode:node,isCollapsed:false,toString:()=> '選択'}:null;
      doc.listeners.selectionchange();
    },
    delay(){let resolve;hold=new Promise(r=>{resolve=r;});return resolve;},
  };
}

test('タイル・地図・カードを文字として描き、空なら地図とリンクを消す',async t=>{
  const {nodes,b,requests,poll,card}=await fixture(t);
  assert.equal(find(nodes.tiles,'a').href,'#g-running');
  assert.equal(all(nodes.tiles).filter(n=>n.tagName==='a').length,1);
  assert.equal(find(nodes.map,'a').href,'#s-task-A');
  assert.ok(card().textContent.includes(attack));
  assert.equal(find(card(),'img'),undefined);
  b.columns=[];
  await poll();
  assert.equal(nodes.groups.textContent,'進行中のタスクはありません');
  assert.equal(nodes.map.textContent,'');
  assert.equal(find(nodes.tiles,'a'),undefined);
  assert.match(nodes.tiles.textContent,/動いている/);
  assert.equal(requests.length,2);
  for(const {path,options} of requests){
    assert.equal(path,'/api/board');
    assert.equal(options.method??'GET','GET');
    assert.equal(options.cache,'no-store');
    assert.equal(new Headers(options.headers).has('X-CoS-Board-Token'),false);
  }
});

test('同一応答・経過だけ・隣だけの更新では開いたカードを外さない',async t=>{
  const {nodes,b,poll,card}=await fixture(t);
  const first=card(),other=card('B'),button=find(first,'button');
  button.listeners.click();
  assert.equal(button['aria-expanded'],'true');
  assert.match(first.textContent,/理由/);
  const counts=all(nodes.groups).map(n=>n.replacements);
  await poll();
  assert.deepEqual(all(nodes.groups).map(n=>n.replacements),counts);
  assert.match(first.textContent,/59 分前/);
  b.generatedAt='2026-01-01T01:00:00Z';
  await poll();
  assert.match(first.textContent,/1 時間前/);
  assert.equal(card(),first);
  b.columns[0].cards[1].title='別の題';
  await poll();
  assert.notEqual(card('B'),other);
  assert.equal(card(),first);
  assert.equal(first.detached,0);
  assert.equal(button['aria-expanded'],'true');
});

test('隣の区分が増減しても既存のカードを外さない',async t=>{
  const {card,b,poll}=await fixture(t);
  const first=card();
  b.columns.push({key:'lost',cards:[task('C')]});
  await poll();
  assert.ok(card('C'));
  b.columns.pop();
  await poll();
  assert.equal(card('C'),undefined);
  assert.equal(card(),first);
  assert.equal(first.detached,0);
});

test('区分移動と本文変更後も全文の開閉を維持',async t=>{
  const {b,card,poll}=await fixture(t);
  find(card(),'button').listeners.click();
  b.columns[0].cards[0].panes[0].status='idle';
  await poll();
  assert.match(card().textContent,/止まっている/);
  assert.equal(find(card(),'button')['aria-expanded'],'true');
  b.columns[0].key='your-turn';
  await poll();
  assert.equal(find(card(),'a').href,'/');
  assert.equal(find(card(),'a').textContent,'ボードで確認');
  const button=find(card(),'button');
  assert.equal(button['aria-expanded'],'true');
  button.listeners.click();
  assert.equal(button['aria-expanded'],'false');
  assert.doesNotMatch(card().textContent,/理由/);
});

test('報告のない台帳外でも pane の題を開ける',async t=>{
  const {b,nodes,poll}=await fixture(t);
  b.columns=[{key:'unlisted',cards:[{kind:'session',workspace:{id:'w',label:'場所'},panes:task('X').panes}]}];
  await poll();
  find(nodes.groups,'button').listeners.click();
  assert.match(nodes.groups.textContent,/端末/);
  assert.equal(nodes.totals.textContent,'進行中 0 件 · 台帳に無いセッション 1');
});

test('選択中は最新の変更だけ保留し、解除で反映',async t=>{
  const {b,card,select,poll}=await fixture(t);
  select(card());
  for(const title of ['変更','最新']){
    b.columns[0].cards[0].title=title;
    await poll();
    assert.match(card().textContent,/題A/);
  }
  select(null);
  assert.match(card().textContent,/最新/);
});

for(const [status,message] of [[401,'登録されていません'],[403,'このページを見る権限がありません']]){
  test(status+' は選択中も内容と保留を消し、再開しない',async t=>{
    const {b,card,select,poll,nodes,requests,doc,win,timers}=await fixture(t,200,true);
    select(card());
    b.columns[0].cards[0].title='保留';
    await poll();
    assert.match(card().textContent,/題A/);
    await poll(status);
    assert.equal(nodes.groups.textContent,'');
    select(null);
    for(const id of ['groups','alerts','connection','map','tiles','totals'])assert.equal(nodes[id].textContent,'');
    assert.ok(nodes.offline.textContent.includes(message));
    assert.equal(find(nodes.offline,'a').href,'/');
    win.listeners.pageshow();
    doc.listeners.visibilitychange();
    await tick();
    assert.equal(requests.length,3);
    assert.equal(timers.size,0);
  });
}

test('非表示中は停止し、中断済みの古い401は復帰後の画面を消さない',async t=>{
  const {delay,poll,doc,card,requests}=await fixture(t);
  const resolve=delay();
  await poll();
  doc.hidden=true;
  doc.listeners.visibilitychange();
  assert.ok(requests[1].options.signal.aborted);
  doc.hidden=false;
  doc.listeners.visibilitychange();
  await tick();
  resolve({status:401,ok:false,json:async()=>({code:'pair_required'})});
  await tick();
  assert.ok(card());
  await poll();
});

test('接続失敗、復帰、再失敗時の保持と再復帰',async t=>{
  const {nodes,poll,card}=await fixture(t,503);
  assert.equal(nodes.offline.textContent,'ボードに接続できません');
  await poll();
  const first=card();
  assert.match(nodes.connection.textContent,/\d\d:\d\d:\d\d に取得/);
  await poll(500);
  assert.equal(card(),first);
  assert.match(nodes.main.className,/stale/);
  assert.ok(nodes.offline.textContent.includes('最後に取れたのは '+nodes.connection.textContent.slice(0,8)));
  await poll();
  assert.equal(nodes.offline.textContent,'');
  assert.doesNotMatch(nodes.main.className,/stale/);
});

test('台帳エラーで案内以外を消し復帰する',async t=>{
  const {nodes,b,poll,card}=await fixture(t);
  assert.ok(card());
  b.ledger={ok:false,reason:'欠損'};
  await poll();
  assert.equal(nodes.groups.textContent,'台帳を読めません（欠損）');
  for(const id of ['tiles','map','alerts','totals'])assert.equal(nodes[id].textContent,'');
  b.ledger={ok:true};
  await poll();
  assert.ok(card());
  assert.equal(nodes.alerts.textContent,'警告');
});
