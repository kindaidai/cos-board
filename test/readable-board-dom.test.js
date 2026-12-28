import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';

class Node {
  constructor(tag,doc) { this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};this._text=''; }
  get textContent() { return this._text+this.children.map(n=>n.textContent).join(''); }
  set textContent(text) { this.children=[];this._text=String(text); }
  append(...nodes) { for(const node of nodes){node.parentNode=this;this.children.push(node);} }
  replaceChildren(...nodes) { this._text='';this.children=[];this.append(...nodes); }
  contains(node) { return node===this||this.children.some(n=>n.contains(node)); }
  addEventListener(type,fn) { (this.listeners[type]??=[]).push(fn); }
  removeEventListener() {}
  setAttribute(key,value) { this[key]=value; }
}
const all=node=>[node,...node.children.flatMap(all)];

test('B: 実際の一覧とカードに改行・箇条書き・安全なインライン表示を反映する',async t=>{
  const doc=new Node('document');doc.ownerDocument=doc;doc.hidden=false;doc.createElement=tag=>new Node(tag,doc);
  const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','detail-ticket','answer-form'];
  const nodes=Object.fromEntries(ids.map(id=>[id,doc.createElement('div')]));
  doc.getElementById=id=>nodes[id];doc.querySelectorAll=()=>[];
  const win={addEventListener(){},getSelection:()=>({isCollapsed:true})};
  const summary='問い: **内容** <img src=x> 回答: 手順 - `first-item` - 確認 次：実行';
  const card={kind:'task',id:'T1',title:'相談',latestReport:{text:summary},workspace:null,asks:[],panes:[],badges:[],diagnostics:[],canFocus:false,prs:[]};
  const turn={key:'ask:T1:1.md',kind:'ask',taskId:'T1',title:'相談',summary,question:'',options:[],canFocus:false,workspace:null,askFile:null,label:'札',prs:[]};
  const data={generatedAt:'2026-11-30T00:00:00Z',ledger:{ok:true},alerts:[],drafts:[],columns:[{key:'working',title:'作業中',available:true,cards:[card]}],turns:[turn],canWrite:false};
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>structuredClone(data)}));
  t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
  globalThis.document=doc;globalThis.window=win;
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js?readable-lines');
  for(let i=0;i<8;i++)await tick();
  const cardSummary=all(nodes.board).find(n=>n.className==='card-summary');
  const turnSummary=all(nodes.turns).find(n=>n.className==='turn-summary');
  const expected='問い: 内容 <img src=x>\n回答: 手順\n• first-item\n• 確認\n次：実行';
  assert.equal(cardSummary.textContent,expected);
  assert.equal(turnSummary.textContent,expected);
  for(const summary of [cardSummary,turnSummary]) {
    assert.ok(all(summary).some(n=>n.tagName==='STRONG'&&n.textContent==='内容'));
    assert.ok(all(summary).some(n=>n.tagName==='CODE'&&n.textContent==='first-item'));
    assert.ok(!all(summary).some(n=>n.tagName==='IMG'));
  }
  assert.equal(cardSummary.title,'問い: 内容 <img src=x> 回答: 手順 - first-item - 確認 次：実行');
  assert.equal(data.columns[0].cards[0].latestReport.text,summary);
  assert.equal(data.turns[0].summary,summary);
});

test('種類、件、題の順に並べ、同じ題を省き、詳細の件を入れ替える',async t=>{
  const {showBoard,row}=await import('./asks-dom-helper.js');
  const subject='配布'.repeat(50);
  const {nodes}=await showBoard(t,{turns:[{...row(1),subject},{...row(2),subject:'題2',title:'題2'}]});
  const [a,b]=all(nodes.turns).filter(n=>n.className==='turn-description');
  assert.deepEqual(a.children.slice(0,3).map(n=>n.className),['turn-kind','turn-subject','turn-summary']);
  assert.equal(a.children[1].title,subject);
  assert.equal(a.children[1].textContent,subject);
  assert.equal(a.children[2].textContent,'題1');
  assert.ok(a.textContent.includes('【cos-1】 · 例 · 場所不明'));
  assert.equal(b.textContent.split('題2').length,2);
  assert.ok(b.textContent.includes('【cos-2】 · 場所不明'));
  const buttons=all(nodes.turns).filter(n=>n.textContent==='全文'&&n.tagName==='BUTTON');
  buttons[0].click();
  assert.equal(nodes['detail-subject'].textContent,subject);
  nodes.detail.close();
  buttons[1].click();
  assert.equal(nodes['detail-subject'].textContent,'題2');
});
test('件を返さない古いサーバーでは、タスクの題を先頭に出す',async t=>{
  const {showBoard,row}=await import('./asks-dom-helper.js');
  const {subject:_,...old}={...row(1),title:'タスクの題'};
  const {nodes}=await showBoard(t,{turns:[old]});
  const node=all(nodes.turns).find(n=>n.className==='turn-subject');
  assert.equal(node.textContent,'タスクの題');assert.equal(node.title,'タスクの題');
});
