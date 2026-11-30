import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.classList={add(){},toggle(){}};this.listeners={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 addEventListener(type,fn){this.listeners[type]=fn;}
 setAttribute(){}
}
const all=node=>[node,...node.children.flatMap(all)];
test('一覧とカードに期限・回答内容・配達状態を安全に表示し、回答ボタンは作らない',async t=>{
 const now=Date.parse('2026-11-30T00:00:00Z');t.mock.method(Date,'now',()=>now);
 const nodes=Object.fromEntries(['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale'].map(id=>[id,new Element('div')]));
 globalThis.document={hidden:false,addEventListener(){},createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[]};globalThis.window={addEventListener(){},getSelection:()=>({isCollapsed:true})};t.after(()=>{delete globalThis.document;delete globalThis.window;});
 const ask={protocol:2,state:'waiting',file:'1.md',number:1,answered:false,title:'選択',question:'質問',options:[],since:null,deadline:'2026-11-30T00:30:00Z',answerBlocked:{code:'disabled',reason:'回答は未対応'}};
 const turn={label:'D1-1',key:'ask:DEMO-101:1.md',kind:'ask',taskId:'DEMO-101',title:'デモ',summary:'選択',question:'質問',options:[],workspace:{id:'wD1',number:1},paneId:null,askFile:'1.md',canFocus:true,direct:false,since:null,sinceSource:null,deadline:ask.deadline,canAnswer:false,answerBlocked:'回答は未対応'};
 const answered=['answered','acked','applied','withdrawn'].map((state,i)=>({...ask,number:i+2,file:`${i+2}.md`,state,answered:true,answer:{by:'cos',choiceText:'<script>表示するだけ</script>',note:''}}));
 const card={kind:'task',id:'DEMO-101',title:'デモ',area:'',type:'',workspace:turn.workspace,badges:[],asks:[ask,...answered,{...ask,number:6,deadline:'2026-11-29T00:00:00Z'}],state:'あなた待ち',ledgerState:'作業中',ledgerStateRaw:'作業中',repos:[],prs:[],panes:[],canFocus:true};
 const board={generatedAt:new Date(now).toISOString(),ledger:{ok:true,activeCount:1,limit:8},alerts:[],drafts:[],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn],cos:null};
 t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>board}));
 await import('../public/board.js');for(let i=0;i<6;i++)await tick();
 assert.ok(all(nodes.turns).some(n=>n.className==='deadline due-soon'&&n.textContent==='期限 11/30 09:30（あと 30 分）'));
 assert.ok(all(nodes.board).some(n=>n.className==='deadline overdue'&&n.textContent.includes('期限切れ')));
 const delivered=all(nodes.board).find(n=>n.textContent?.startsWith('答え済み:'));
 for(const label of ['配達中','適用中','適用済み','取り下げ'])assert.ok(delivered.textContent.includes(label));
 assert.ok(delivered.textContent.includes('<script>表示するだけ</script>'));assert.ok(!all(nodes.board).some(n=>n.tagName==='script'));
 assert.ok(![...all(nodes.board),...all(nodes.turns)].some(n=>n.tagName==='button'&&n.textContent==='答える'));
});
