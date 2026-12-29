import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';

// Minimal DOM adapter: exercises our rendering/event wiring, without emulating browser layout.
class Node {
  constructor(tag,document) {this.tagName=tag;this.document=document;this.children=[];this.dataset={};this.listeners={};this.className='';this.textContent='';this.open=false;this.classList={add:()=>{},toggle:()=>{}};}
  append(...nodes) {for(const n of nodes){n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes) {this.children=[];this.append(...nodes);}
  addEventListener(type,fn) {this.listeners[type]=fn;}
  setAttribute() {}
  focus() {this.document.activeElement=this;}
  showModal() {this.open=true;}
  click() {const event={stopped:false,stopPropagation(){this.stopped=true;}};for(let n=this;n;n=n.parent){n.listeners.click?.(event);if(event.stopped)break;}}
}
const descendants=n=>[n,...n.children.flatMap(descendants)];
test('短いカードを全列と下書きに描画し、問いとpaneと閉じるの操作を保つ',async t=>{
  const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','answer-form'];
  const doc={hidden:false,listeners:{},activeElement:null,addEventListener(type,fn){this.listeners[type]=fn;},createElement(tag){return new Node(tag,this);},getElementById(id){return this.nodes[id];},querySelectorAll(){return Object.values(this.nodes).flatMap(descendants).filter(n=>n.dataset.focusId);}};
  doc.nodes=Object.fromEntries(ids.map(id=>[id,new Node('div',doc)]));
  const win={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},getSelection:()=>({isCollapsed:true})};
  const ask={file:'1.md',number:1,answered:false,title:'相談',question:'質問の本文',options:['選択肢の本文'],body:'問いの全文',since:null,deadline:'2000-01-01T00:00:00Z'};
  const pane={paneId:'wD1:p1',name:'担当',status:'idle',role:'lead',cwd:'/demo',repo:'REPO',title:'端末タイトル'};
  const card={kind:'task',id:'DEMO-101',title:'長い題',workspace:{id:'wD1',number:1},area:'区画',type:'種類',badges:['片付け待ち'],diagnostics:['診断の全文'],asks:[ask,{...ask,number:2,file:'2.md',answered:true}],panes:[pane],canFocus:true,canClose:true,reason:'列の理由',repos:['リポジトリ'],prs:['PR'],latestNote:{state:'note',request:1,at:'2026-11-30T00:00:00Z',text:'最新のメモ'},latestReport:{state:'working',request:1,at:'2026-11-30T00:00:00Z',text:'報告\n https://example.test/  続き'},nextAction:'次の一手',updatedAt:'2026-01-01T00:00:00Z'};
  const data={generatedAt:'2026-11-30T00:00:00Z',ledger:{ok:true},alerts:[],drafts:[{...card,id:'DEMO-102',workspace:null,canFocus:false,canClose:false,asks:[],panes:[]}],columns:['your-turn','working','external','done','lost','unlisted'].map(key=>({key,title:key,available:true,cards:[card]})),turns:[],canWrite:true};
  const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push([url,options]);return {ok:true,json:async()=>data};});
  t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
  globalThis.document=doc;globalThis.window=win;t.after(()=>{delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js?stage11');
  const settle=async()=>{for(let i=0;i<8;i++)await tick();};await settle();
  const refresh=async()=>{win.listeners.pageshow();await settle();};
  const article=()=>descendants(doc.nodes.board).find(n=>n.tagName==='article');
  const nodes=()=>descendants(article());
  const button=text=>nodes().find(n=>n.tagName==='button'&&n.textContent===text);
  assert.equal(descendants(doc.nodes.board).filter(n=>n.tagName==='article').length,6);
  assert.equal(nodes().find(n=>n.tagName==='h3').title,'長い題');
  assert.ok(nodes().some(n=>n.textContent==='場所 1 · DEMO-101'));
  assert.ok(descendants(doc.nodes.drafts).some(n=>n.textContent==='DEMO-102'));
  assert.ok(descendants(doc.nodes.drafts).some(n=>n.textContent==='開ける場所がありません'));
  const summary=nodes().find(n=>n.className==='card-summary');assert.equal(summary.textContent,'報告 https://example.test/ 続き');assert.equal(summary.title,summary.textContent);
  assert.deepEqual(nodes().filter(n=>n.className==='badge').map(n=>[n.textContent,n.title]),[['片付け待ち',undefined],['読めない行あり','診断の全文']]);
  for(const cls of ['detail','updated','task-diagnostics','turn-question','turn-options','pane-open'])assert.ok(!nodes().some(n=>n.className===cls),cls);
  assert.equal(nodes().filter(n=>n.className==='ask-box').length,1);
  assert.ok(nodes().some(n=>n.textContent==='【DEMO-101-1】相談'));
  assert.ok(nodes().some(n=>n.className==='deadline overdue'));
  const row=nodes().find(n=>n.className==='ask-detail');row.focus();await refresh();assert.equal(doc.activeElement.dataset.focusId,'turn-detail:card:ask:DEMO-101:1.md');assert.ok(nodes().includes(doc.activeElement));
  doc.activeElement.click();await settle();assert.ok(descendants(doc.nodes['detail-body']).some(n=>n.textContent==='問いの全文'));assert.ok(!calls.some(([url])=>url==='/api/focus'));
  ask.canAnswer=true;await refresh();assert.ok(button('答える'));
  ask.canAnswer=false;ask.answerBlocked={reason:'押せない理由'};ask.stale=true;card.asks.push({...ask,number:3,file:'3.md',title:'二番目',stale:false});
  card.panes=[pane,{...pane,paneId:'wD1:p2',name:'隣',role:'sibling'}];await refresh();
  assert.equal(nodes().filter(n=>n.className.startsWith('ask-box')).length,2);assert.ok(nodes().some(n=>n.textContent==='古い問いの可能性'));assert.ok(!nodes().some(n=>n.textContent==='押せない理由'));assert.ok(!button('答える'));
  assert.equal(nodes().filter(n=>n.className==='pane-open').length,2);assert.equal(button('idle 担当（主担当）').title,'/demo');
  button('idle 担当（主担当）').click();await settle();assert.deepEqual(JSON.parse(calls.find(([url])=>url==='/api/focus')[1].body),{workspaceId:'wD1',paneId:'wD1:p1'});
  card.panes=[{...pane,status:'blocked',prompt:{ok:true,question:'許可の本文',options:['許可の選択肢']}}];data.turns=[{key:'pane:wD1:p1',kind:'permission',summary:'許可',question:'許可の本文',options:[],title:'担当',paneId:'wD1:p1',workspace:card.workspace,canFocus:true,direct:true}];await refresh();
  assert.ok(button('blocked 担当（主担当）'));assert.ok(nodes().some(n=>n.textContent==='許可待ち'));assert.ok(button('画面を読む'));assert.ok(!nodes().some(n=>n.textContent==='許可の本文'));
  button('画面を読む').click();await settle();assert.equal(doc.nodes.detail.open,true);
  button('場所 1 を閉じる').click();await settle();assert.ok(!calls.some(([url])=>url==='/api/close'));button('場所 1 を閉じる（確定）').click();await settle();assert.equal(calls.filter(([url])=>url==='/api/close').length,1);
  card.asks=[];card.panes=[];await refresh();assert.ok(!nodes().some(n=>n.className.startsWith('ask-box')));
  article().click();await settle();assert.deepEqual(JSON.parse(calls.filter(([url])=>url==='/api/focus').at(-1)[1].body),{workspaceId:'wD1'});
});
