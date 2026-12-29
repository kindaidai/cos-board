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
async function mountBoard(t) {
  const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale'];
  const doc={hidden:false,listeners:{},activeElement:null,addEventListener(type,fn){this.listeners[type]=fn;},createElement(tag){return new Node(tag,this);},getElementById(id){return this.nodes[id];},querySelectorAll(){return Object.values(this.nodes).flatMap(descendants).filter(n=>n.dataset.focusId);}};
  doc.nodes=Object.fromEntries(ids.map(id=>[id,new Node('div',doc)]));
  const win={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},getSelection:()=>({isCollapsed:true})};
  const ask={needsMac:true,file:'1.md',number:1,answered:false,title:'題',question:'質問',options:[],body:'全文',error:null,since:null};
  const turn={needsMac:true,key:'ask:T1:1.md',kind:'ask',taskId:'T1',title:'タスク',summary:'題',question:'',options:[],workspace:{id:'w1',number:1},paneId:null,askFile:'1.md',canFocus:true,direct:false,since:null,sinceSource:null};
  const card={kind:'task',id:'T1',title:'タスク',area:'',type:'',workspace:{id:'w1',number:1},badges:[],asks:[ask],askError:null,state:'あなた待ち',ledgerState:'作業中',ledgerStateRaw:'作業中',repos:[],prs:[],panes:[],canFocus:true};
  const board={generatedAt:'2026-11-27T00:00:00.000Z',ledger:{ok:true,activeCount:1,limit:8},alerts:[],drafts:[],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn],cos:null};
  ask.options=['A. 進める（推奨）','B. <script>待つ</script>'];
  turn.question=ask.question; turn.options=ask.options;
  const requests=[];
  t.mock.method(globalThis,'fetch',async(url)=>{requests.push(url);return {ok:true,json:async()=>board};});
  globalThis.document=doc; globalThis.window=win;
  await import('../public/board.js?'+encodeURIComponent(t.name));
  const settle=async()=>{for(let i=0;i<6;i++) await tick();doc.hidden=true;doc.listeners.visibilitychange();};
  t.after(()=>{doc.hidden=true;doc.listeners.visibilitychange();delete globalThis.document;delete globalThis.window;});
  await settle();
  return {doc,win,board,card,ask,turn,requests,settle};
}
test('迷子は再描画で0→1→0件と出入りし、取得できないときは元の位置に残る',async t=>{
  const {doc,win,board,card,settle}=await mountBoard(t);
  const lost={key:'lost',title:'迷子',available:true,cards:[]};
  board.columns=[{key:'done',title:'完了',available:true,cards:[]},lost,
    {key:'unlisted',title:'台帳に無いセッション',available:true,cards:[]}];
  const redraw=async()=>{
    doc.hidden=false;win.listeners.pageshow();await settle();
    return doc.nodes.board.children.map(n=>n.className);
  };
  const empty=['column done','column unlisted'];
  const visible=['column done','column lost','column unlisted'];
  assert.deepEqual(await redraw(),empty);
  lost.cards=[card];
  assert.deepEqual(await redraw(),visible);
  assert.ok(descendants(doc.nodes.board.children[1]).some(n=>n.tagName==='article'));
  lost.cards=[];
  assert.deepEqual(await redraw(),empty);
  lost.available=false;
  assert.deepEqual(await redraw(),visible);
  assert.ok(descendants(doc.nodes.board.children[1]).some(n=>n.textContent==='取得できません'));
});
test('問い枠と一覧と詳細の Mac が要る印を表示し再描画でフォーカスを保つ',async t=>{
  const {doc,win,ask,turn,requests,settle}=await mountBoard(t);
  const article=descendants(doc.nodes.board).find(n=>n.tagName==='article');
  const box=descendants(article).find(n=>n.className==='ask-box');
  const description=descendants(doc.nodes.turns).find(n=>n.className==='turn-description');
  for (const parent of [description]) {
    const question=descendants(parent).find(n=>n.className==='turn-question');
    assert.equal(question?.textContent,'質問');
    const list=descendants(parent).find(n=>n.className==='turn-options');
    assert.equal(list?.tagName,'ul');
    assert.deepEqual(list.children.map(n=>n.textContent),ask.options);
    assert.equal(list.children[0].className,'recommended');
    assert.equal(list.children[1].className,'');
    assert.ok(!descendants(parent).some(n=>n.tagName==='script'));
  }
  assert.ok(!descendants(box).some(n=>['turn-question','turn-options'].includes(n.className)));
  assert.ok(description.children.indexOf(description.children.find(n=>n.className==='turn-summary'))<description.children.indexOf(description.children.find(n=>n.className==='turn-question')));
  assert.ok(descendants(box).some(n=>n.className==='badge'&&n.textContent==='Mac が要る'));
  assert.ok(descendants(doc.nodes.turns).some(n=>n.className==='badge'&&n.textContent==='Mac が要る'));
  const button=descendants(box).find(n=>n.tagName==='button');
  const detailIds=doc.querySelectorAll().map(n=>n.dataset.focusId);
  assert.equal(new Set(detailIds).size,detailIds.length,'一覧とカードでフォーカスIDを重複させない');
  button.focus();
  doc.hidden=false;win.listeners.pageshow();await settle();
  assert.ok(descendants(doc.nodes.board).includes(doc.activeElement),'再描画後もカード内のボタン');
  const newBox=descendants(doc.nodes.board).find(n=>n.className==='ask-box');
  newBox.click(); await tick();
  assert.equal(doc.nodes.detail.open,true);
  assert.ok(descendants(doc.nodes['detail-body']).some(n=>n.className==='badge'&&n.textContent==='Mac が要る'));
  assert.ok(descendants(doc.nodes['detail-body']).some(n=>n.textContent==='全文'));
  assert.ok(!requests.includes('/api/focus'),'問い枠のクリックを場所へ流さない');
  ask.question=''; ask.options=[]; turn.question=''; turn.options=[];
  doc.hidden=false;win.listeners.pageshow();await settle();
  assert.ok(!descendants(doc.nodes.turns).some(n=>['turn-question','turn-options'].includes(n.className)));
  assert.ok(!descendants(doc.nodes.board).some(n=>['turn-question','turn-options'].includes(n.className)));
});
