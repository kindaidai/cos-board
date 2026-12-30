import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {DomNode,all,buttons} from './one-tap-helpers.js';
import {item,feed,at} from './slack-fixture.js';

async function setup(t){
 class Node extends DomNode{
  showModal(){this.open=true;}
  close(){this.open=false;}
  contains(n){return all(this).includes(n);}
 }
 const nodes={},listeners={},selection={isCollapsed:true},timers=[];
 const doc=globalThis.document={hidden:false,createElement:tag=>new Node(tag),getElementById:id=>nodes[id]??=new Node('div'),
  querySelectorAll:()=>[],addEventListener:(type,fn)=>{listeners[type]=fn;}};
 globalThis.window={location:{hostname:'board.example.ts.net'},getSelection:()=>selection,addEventListener:(type,fn)=>{listeners[type]=fn;},
  setInterval:(fn,ms)=>timers.push({fn,ms})};
 let clock=Date.parse(at)+300000,expired=false;
 t.mock.method(Date,'now',()=>clock);
 t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
 t.after(()=>{delete globalThis.document;delete globalThis.window;});
 const card={kind:'task',id:'DEMO-101',title:'サンプル機能',slack:{open:1,reference:0,handled:0},asks:[],panes:[],badges:[],diagnostics:[],prs:[]};
 const row=item({needs:'me',related:[{id:card.id,title:card.title}]});
 const entry={...row,stage:'received',routes:[]};
 const data={generatedAt:at,ledger:{ok:true},drafts:[],alerts:[],turns:[],columns:[{key:'working',title:'作業中',available:true,cards:[card]}],canWrite:false,
  slack:feed([row]),slackIntake:{ok:true,counts:{received:1},pending:1,oldestPendingAt:at,latest:entry,items:[entry],omitted:0,partial:false}};
 t.mock.method(globalThis,'fetch',async path=>{
  if(path==='/api/pair'){expired=false;return {status:204};}
  if(expired)return {status:401,json:async()=>({code:'pair_required'})};
  return {ok:true,json:async()=>structuredClone(data)};
 });
 const refresh=async()=>{listeners.pageshow();await tick();};
 await import('../public/board.js?'+encodeURIComponent(t.name));await tick();
 return {nodes,data,entry,selection,refresh,band:doc.getElementById('slack-intake'),expire:()=>{expired=true;},
  advance:ms=>{clock+=ms;for(const timer of timers)if(timer.ms===1000)timer.fn();}};
}
test('同じデータで時計だけ進めて警告し、本文と開閉を保つ',async t=>{
 const {band,advance,refresh,data,entry,selection}=await setup(t);
 assert.match(band.textContent,/未処理 1/);assert.equal(buttons(band).length,0);
 assert.equal(all(band).find(n=>n.tagName==='A').href,entry.url);
 const fold=band.children[0];fold.open=true;fold.listeners.toggle?.[0]();
 assert.doesNotMatch(band.textContent,/いちばん古い件/);
 advance(1000);assert.match(band.textContent,/いちばん古い件 5 分/);
 assert.ok(all(band).some(n=>n.className?.includes('warn')));
 advance(60000);assert.match(band.textContent,/いちばん古い件 6 分/);
 data.alerts.push({level:'warn',message:'更新'});await refresh();assert.equal(band.children[0],fold);
 Object.assign(selection,{isCollapsed:false,anchorNode:fold});entry.summary='要約';await refresh();assert.doesNotMatch(band.textContent,/要約/);
 selection.isCollapsed=true;await refresh();assert.match(band.textContent,/要約/);assert.equal(band.children[0].open,true);
});
test('登録切れで消し、同じデータで再登録すると閉じて表示',async t=>{
 const {band,nodes,expire,refresh}=await setup(t);
 assert.match(band.textContent,/受けた/);
 band.children[0].open=true;band.children[0].listeners.toggle?.[0]();
 expire();await refresh();assert.equal(band.hidden,true);assert.equal(band.textContent,'');
 await nodes['pair-form'].listeners.submit[0]({preventDefault(){}});await tick();
 assert.equal(band.hidden,false);assert.match(band.textContent,/受けた/);assert.equal(band.children[0].open,false);
});
test('モーダルを開いたまま段階だけ更新、読み取り失敗と帯なしも扱う',async t=>{
 const {nodes,data,entry,refresh,band}=await setup(t);
 buttons(nodes.board).find(n=>n.className?.includes('slack-detail')).click();
 const body=nodes['detail-body'];assert.match(body.textContent,/受けた/);
 entry.stage='woken';await refresh();assert.match(body.textContent,/CoS に渡した/);
 data.slackIntake={ok:false,reason:'確認できません'};await refresh();assert.match(band.textContent,/確認できません/);
 for(const value of [null,undefined]){
  data.slackIntake=value;await refresh();assert.equal(band.hidden,true);assert.doesNotMatch(body.textContent,/CoS に渡した/);
 }
});

test('帯の再描画で開いた一覧のスクロール位置を保つ',async t=>{
 const {band,entry,refresh}=await setup(t);
 const list=()=>all(band).find(n=>n.className==='intake-list');
 band.children[0].open=true;
 list().scrollTop=145;
 entry.summary='更新後';await refresh();
 assert.match(band.textContent,/更新後/);
 assert.equal(list().scrollTop,145);
});

test('帯の再描画で summary のフォーカスを保ち、別の場所からは奪わない',async t=>{
 const {band,entry,refresh,nodes}=await setup(t);
 const summary=()=>all(band).find(n=>n.tagName==='SUMMARY');
 const create=document.createElement;
 document.createElement=tag=>{
  const node=create(tag);
  node.focus=()=>{document.activeElement=node;};
  return node;
 };
 document.activeElement=summary();
 entry.stage='woken';await refresh();
 assert.match(band.textContent,/CoS に渡した/);
 assert.ok(document.activeElement===summary());
 document.activeElement=nodes.board;
 entry.stage='unrecorded';await refresh();
 assert.equal(document.activeElement,nodes.board);
});
