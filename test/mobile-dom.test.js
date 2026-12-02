import test from 'node:test';import assert from 'node:assert/strict';import {setImmediate as tick} from 'node:timers/promises';
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.dataset={};this.classList={add(){},toggle(){}};this.textContent='';this.value='';this.hidden=false;}
  append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;this.textContent='';}addEventListener(k,fn){this.listeners[k]=fn;}removeEventListener(k){delete this.listeners[k];}setAttribute(k,v){this[k]=v;}focus(){}showModal(){this.open=true;}close(){this.open=false;this.listeners.close?.();}getBoundingClientRect(){return {left:0,right:300,top:0,bottom:500};}
}
const all=n=>[n,...n.children.flatMap(all)],button=(n,label)=>all(n).find(n=>n.tagName==='button'&&n.textContent===label);
let serial=0;
async function fixture(t,{via='remote',canOperateMac=false,canPaneSend=false}={}){
  const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','detail-ticket','answer-form','pane-send-form','permission-actions','pair','pair-form','pair-code','pair-error','mac-operation-help'];
  const nodes=Object.fromEntries(ids.map(id=>[id,new Element('div')])),listeners={},windowListeners={};
  const doc={hidden:false,title:'CoS ボード',createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[],addEventListener(k,fn){listeners[k]=fn;}};
  globalThis.document=doc;globalThis.window={location:{hostname:via==='remote'?'board.example.ts.net':'localhost',hash:'#token='+'b'.repeat(64)},sessionStorage:{setItem(){},getItem(){return 'b'.repeat(64);}},history:{replaceState(){}},getSelection:()=>({isCollapsed:true}),addEventListener(k,fn){windowListeners[k]=fn;}};
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  const ask={number:1,file:'1.md',title:'確認',question:'選んでください',options:[],choices:[{id:1,text:'はい',recommended:false},{id:2,text:'いいえ',recommended:false}],body:'非公開の本文',answered:false,canAnswer:true,openId:'open-demo',paneSend:{sendable:true,token:'a'.repeat(64),paneId:'wD1:p1',attempt:null}};
  const turn={key:'ask:DEMO-101:1.md',kind:'ask',taskId:'DEMO-101',askFile:'1.md',title:'確認',summary:'確認',options:[],question:'選んでください',workspace:{id:'wD1',number:1},canFocus:true,canAnswer:true};
  const card={kind:'task',id:'DEMO-101',title:'デモ',workspace:turn.workspace,badges:[],asks:[ask],state:'あなた待ち',ledgerState:'作業中',repos:[],prs:[],panes:[{paneId:'wD1:p1',name:'DEMO-101',role:'lead',status:'idle',agent:'claude'}],canFocus:true,canClose:true,waiter:{alive:true}};
  let data={generatedAt:new Date().toISOString(),ledger:{ok:true},alerts:[{level:'warn',message:'非公開の帯'}],drafts:[{...card,id:'DEMO-102'}],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn],cos:{workspaceId:'wD1',paneId:'wD1:p1'},canWrite:true,canPaneSend,canOperateMac,settings:{answers:'on',via}};
  let unregistered=false,pairFails=false,heldWrite=null,heldPoll=null;const requests=[],timers=[];let now=Date.now();t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const item={fn,ms};timers.push(item);return item;});t.mock.method(globalThis,'clearTimeout',item=>{const i=timers.indexOf(item);if(i>=0)timers.splice(i,1);});
  t.mock.method(globalThis,'fetch',async(path,options={})=>{
    requests.push({path,options});if(path==='/api/pair'){if(pairFails)return {status:403,ok:false,json:async()=>({error:'<img src=x onerror=alert(1)>'})};unregistered=false;return {status:204,ok:true};}
    if(path==='/api/answer'&&heldWrite)return new Promise(resolve=>{heldWrite.resolve=resolve;});
    if(path==='/api/board'&&heldPoll&&!heldPoll.resolve)return new Promise(resolve=>{heldPoll.resolve=resolve;});
    if(unregistered)return {status:401,ok:false,json:async()=>({code:'pair_required',error:'登録してください'})};
    if(path==='/api/board')return {status:200,ok:true,json:async()=>structuredClone(data)};
    return {status:201,ok:true,json:async()=>({})};
  });
  await import(`../public/board.js?mobile=${serial++}`);const settle=async()=>{for(let i=0;i<8;i++)await tick();};await settle();
  return {nodes,doc,data,requests,timers,listeners,windowListeners,holdPoll(){heldPoll={};return ()=>heldPoll.resolve({status:401,ok:false,json:async()=>({code:'pair_required'})});},holdWrite(){heldWrite={};return ()=>heldWrite.resolve({status:401,ok:false,json:async()=>({code:'pair_required'})});},unregister(){unregistered=true;},failPair(){pairFails=true;},async poll(){timers.find(t=>t.ms===(via==='remote'?10000:1000))?.fn();await settle();},ready(){now+=400;timers.filter(t=>t.ms===400).forEach(t=>t.fn());},settle};
}
test('権限の無い画面に focus・close・pane-send を表示せず、remote token を送らない',async t=>{
  const f=await fixture(t);assert.ok(button(f.nodes.turns,'答える'));
  for(const n of [f.nodes.turns,f.nodes.board])assert.ok(!all(n).some(n=>n.tagName==='button'&&/場所 .*開く|CoS（|閉じる|この pane へ送る|↗/.test(n.textContent)));
  assert.ok(!all(f.nodes.turns).some(n=>n.textContent.includes('--open')));assert.equal(f.requests[0].options.headers['X-CoS-Board-Token'],undefined);
  button(f.nodes.turns,'全文').listeners.click({stopPropagation(){}});assert.ok(!all(f.nodes['detail-body']).some(n=>n.className?.includes('detail-focus')));assert.equal(f.nodes['pane-send-form'].children.length,0);
});
for(const trigger of ['poll','answer'])test(`401 ${trigger} はボード・モーダル・下書きを捨て、登録後に取得を再開`,async t=>{
  const f=await fixture(t);button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();const note=all(f.nodes['answer-form']).find(n=>n.tagName==='textarea');note.value='秘密の下書き';note.listeners.input();assert.equal(f.nodes.detail.open,true);
  f.unregister();if(trigger==='poll')await f.poll();else {button(f.nodes['answer-form'],'1. はい').listeners.click();await f.settle();}
  assert.equal(f.nodes.detail.open,false);assert.equal(f.doc.title,'CoS ボード');for(const id of ['board','turns','drafts','alerts','answer-form','pane-send-form','detail-body','detail-title','detail-subtitle','detail-ticket']){assert.equal(f.nodes[id].children.length,0,id);assert.equal(f.nodes[id].textContent,'',id);}
  assert.equal(f.nodes.pair.hidden,false);assert.ok(!f.timers.some(t=>t.ms===10000));f.windowListeners.pageshow();await f.settle();assert.ok(!f.timers.some(t=>t.ms===10000));
  f.nodes['pair-code'].value='ABCD-EFGH';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes.pair.hidden,true);assert.ok(f.timers.some(t=>t.ms===10000));
  button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});assert.equal(all(f.nodes['answer-form']).find(n=>n.tagName==='textarea').value,'');
  for(const req of f.requests)assert.equal(req.options.headers?.['X-CoS-Board-Token'],undefined);
});
test('登録失敗の error は textContent にだけ出す',async t=>{
  const f=await fixture(t);f.unregister();await f.poll();f.failPair();f.nodes['pair-code'].value='BAD';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes['pair-error'].textContent,'<img src=x onerror=alert(1)>');assert.equal(f.nodes['pair-error'].children.length,0);assert.equal(f.nodes.pair.hidden,false);
});
test('古い回答の401が遅れても、完了した新しい登録を破棄しない',async t=>{
  const f=await fixture(t),release=f.holdWrite();button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();button(f.nodes['answer-form'],'1. はい').listeners.click();await f.settle();
  f.unregister();await f.poll();f.nodes['pair-code'].value='ABCD-EFGH';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes.pair.hidden,true);
  release();await f.settle();assert.equal(f.nodes.pair.hidden,true);assert.ok(f.nodes.board.children.length>0);assert.ok(f.timers.some(t=>t.ms===10000));
});
test('中断された古いpollの401も、完了した新しい登録を破棄しない',async t=>{
  const f=await fixture(t);button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();const release=f.holdPoll();await f.poll();
  f.unregister();button(f.nodes['answer-form'],'1. はい').listeners.click();await f.settle();f.nodes['pair-code'].value='ABCD-EFGH';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes.pair.hidden,true);
  release();await f.settle();assert.equal(f.nodes.pair.hidden,true);assert.ok(f.nodes.board.children.length>0);assert.ok(f.timers.some(t=>t.ms===10000));
});

for(const canOperateMac of [false,true])test(`Mac 操作の案内は権限に従う: ${canOperateMac}`,async t=>{
  const f=await fixture(t,{canOperateMac});
  if(!canOperateMac)assert.ok(!all(f.nodes.board).some(n=>n.textContent==='開ける場所がありません'));
  assert.equal(f.nodes['mac-operation-help'].hidden,!canOperateMac);
  f.data.canOperateMac=!canOperateMac;await f.poll();
  assert.equal(f.nodes['mac-operation-help'].hidden,canOperateMac);
});
test('local で場所が無いカードには案内を残す',async t=>{
  const f=await fixture(t,{via:'local',canOperateMac:true});
  f.data.columns[0].cards[0].canFocus=false;await f.poll();
  assert.ok(all(f.nodes.board).some(n=>n.textContent==='開ける場所がありません'));
});
