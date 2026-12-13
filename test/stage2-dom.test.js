import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.dataset={};this.classList={add(){},toggle(){}};this.listeners={};}
  append(...nodes) {this.children.push(...nodes);}
  replaceChildren(...nodes) {this.children=nodes;}
  addEventListener(type,fn) {this.listeners[type]=fn;}
  setAttribute() {}
}
const all=node=>[node,...node.children.flatMap(all)];
test('一覧とカードに札を描画し、取得完了の1秒後に次を予約する',async t=>{
  const nodes=Object.fromEntries(['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale'].map(id=>[id,new Element('div')]));
  const doc={hidden:false,addEventListener(){},createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[]};
  const win={addEventListener(){},getSelection:()=>({isCollapsed:true})};
  const ask={file:'2.md',number:2,answered:false,title:'選択',question:'質問',options:[],since:null};
  const turn={label:'DEMO-101-2',key:'ask:DEMO-101:2.md',kind:'ask',taskId:'DEMO-101',title:'デモ',summary:'選択',question:'質問',options:[],workspace:{id:'w1C8',number:1},paneId:null,askFile:'2.md',canFocus:true,direct:false,since:null,sinceSource:null};
  const card={kind:'task',id:'DEMO-101',title:'デモ',area:'',type:'',workspace:turn.workspace,badges:[],asks:[ask],state:'あなた待ち',ledgerState:'作業中',ledgerStateRaw:'作業中',repos:[],prs:[],panes:[],canFocus:true};
  const board={generatedAt:'2026-11-27T00:00:00.000Z',ledger:{ok:true,activeCount:1,limit:8},alerts:[],drafts:[],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn],cos:null};
  const delays=[];
  t.mock.method(globalThis,'setTimeout',(_fn,ms)=>{delays.push(ms);return delays.length;});
  t.mock.method(globalThis,'clearTimeout',()=>{});
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>board}));
  globalThis.document=doc;globalThis.window=win;
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js');for(let i=0;i<6;i++) await tick();
  assert.ok(all(nodes.turns).some(n=>n.textContent==='【DEMO-101-2】選択'));
  assert.ok(all(nodes.board).some(n=>n.textContent==='【DEMO-101-2】選択'));
  assert.ok(all(nodes.turns).some(n=>n.textContent==='答えるのは CoS の画面です（札と番号を書く。例: my-task-2 1）'));
  assert.deepEqual(delays,[5000,1000]);
});
