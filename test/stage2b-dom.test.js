import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.dataset={};this.classList={add(){},toggle(){}};this.listeners={};}
  append(...nodes) {this.children.push(...nodes);}
  replaceChildren(...nodes) {this.children=nodes;}
  addEventListener(type,fn) {this.listeners[type]=fn;}
  setAttribute() {}
  showModal() {this.open=true;}
}
const all=node=>[node,...node.children.flatMap(all)];
test('古い問いはカードの行から全文を開き、診断を札に出す',async t=>{
  const nodes=Object.fromEntries(['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale'].map(id=>[id,new Element('div')]));
  const doc={hidden:false,addEventListener(){},createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[]};
  const win={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},getSelection:()=>({isCollapsed:true})};
  const ask={file:'1.md',number:1,answered:false,stale:true,title:'古い相談',question:'質問',request:2,options:[],body:'全文<script>表示する文字</script>',since:null};
  const card={kind:'task',id:'DEMO-201',title:'デモ',area:'',type:'',workspace:{id:'wD201',number:1},currentRequest:3,badges:[],asks:[ask],state:'作業中',ledgerState:'作業中',ledgerStateRaw:'作業中',repos:[],prs:[],panes:[],canFocus:true,needsCheck:'確認事項',diagnostics:['state.md 8 行目: 表ではない行があります','brief.md 1 行目: 答えの番号を読めません']};
  const board={generatedAt:'2026-11-30T01:00:00.000Z',ledger:{ok:true,activeCount:1,limit:8},alerts:[],drafts:[],columns:[{key:'working',title:'作業中',available:true,cards:[card]}],turns:[],cos:null};
  t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>board}));
  globalThis.document=doc;globalThis.window=win;t.after(()=>{delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js');for(let i=0;i<6;i++)await tick();
  const article=all(nodes.board).find(n=>n.tagName==='article');
  const box=all(article).find(n=>n.className==='ask-box stale-ask');assert.ok(box);
  assert.ok(all(box).some(n=>n.textContent==='古い問いの可能性'));
  const diagnostics=all(article).find(n=>n.textContent==='読めない行あり');
  assert.equal(diagnostics.title,card.diagnostics.join('\n'));
  const button=all(box).find(n=>n.className==='ask-detail');assert.ok(button);
  button.listeners.click({stopPropagation(){}});
  assert.equal(nodes.detail.open,true);assert.ok(all(nodes['detail-body']).some(n=>n.textContent===ask.body));
  assert.ok(!all(article).some(n=>n.tagName==='script'));
  assert.ok(!all(nodes.turns).some(n=>n.className==='turn-row'));
  const summary=()=>all(nodes.turns).find(n=>n.className==='stale-asks');
  const checkSummary=(count,labels)=>{
    assert.ok(summary());
    assert.equal(summary().children[0].textContent,`古い問いの可能性 ${count} 件（数えていません）: `);
    assert.deepEqual(all(summary()).filter(n=>n.tagName==='button').map(n=>n.textContent),labels);
    assert.equal(all(nodes.turns).find(n=>n.tagName==='h2').textContent,'あなたの番 0 件');
    assert.equal(nodes.turns.children.at(-1),summary());
  };
  checkSummary(1,['DEMO-201-1']);
  all(summary()).find(n=>n.tagName==='button').listeners.click({stopPropagation(){}});
  assert.ok(all(nodes['detail-body']).some(n=>n.textContent===ask.body));
  const other={...ask,file:'4.md',number:4,body:'別の問いの全文'};
  card.asks.push({...ask,file:'2.md',number:2,answered:true},{...ask,file:'3.md',number:3,stale:false});
  board.drafts.push({...card,id:'DEMO-202',workspace:{id:'wD202',number:2},asks:[other]});
  const refresh=async()=>{win.listeners.pageshow();for(let i=0;i<6;i++)await tick();};
  await refresh();checkSummary(2,['DEMO-202-4','DEMO-201-1']);
  all(summary()).find(n=>n.tagName==='button').listeners.click({stopPropagation(){}});
  assert.ok(all(nodes['detail-body']).some(n=>n.textContent===other.body));
  ask.answered=true;board.drafts=[];await refresh();
  assert.equal(summary(),undefined);
  assert.equal(all(nodes.turns).find(n=>n.tagName==='h2').textContent,'あなたの番 0 件');
});
