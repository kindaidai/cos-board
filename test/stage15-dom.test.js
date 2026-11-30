import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
class Node {
 constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};this._text='';}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}set textContent(text){this.children=[];this._text=String(text);}
 append(...nodes){for(const n of nodes){if(n.parentNode)n.parentNode.children.splice(n.parentNode.children.indexOf(n),1);n.parentNode=this;this.children.push(n);}}
 insertBefore(n,before){n.parentNode=this;this.children.splice(this.children.indexOf(before),0,n);}replaceChildren(...nodes){for(const child of this.children)child.parentNode=null;this._text='';this.children=[];this.append(...nodes);}
 contains(n){return n===this||this.children.some(c=>c.contains(n));}addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}removeEventListener(){}setAttribute(k,v){this[k]=v;}
 showModal(){this.open=true;}close(){this.open=false;this.fire('close');}getBoundingClientRect(){return {left:10,right:500,top:10,bottom:500};}
 fire(type,extra={}){const event={type,target:this,stopPropagation(){},preventDefault(){},...extra};for(const fn of this.listeners[type]??[])fn(event);}click(){this.fire('click');}focus(){}
}
const all=n=>[n,...n.children.flatMap(all)],settle=async()=>{for(let i=0;i<8;i++)await tick();};
let serial=0;
async function scenario(t,{paneOnly=false,canAnswer=!paneOnly,cos=false}={}){
 const doc=new Node('document');doc.ownerDocument=doc;doc.createElement=tag=>new Node(tag,doc);
 const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','detail-ticket','answer-form','permission-actions'];
 const nodes=Object.fromEntries(ids.map(id=>[id,doc.createElement('div')]));doc.getElementById=id=>nodes[id];doc.querySelectorAll=()=>[];
 const ask={file:'1.md',number:1,form:'work',paneOnly,title:'手作業',body:'# ask/1 手作業\n- 種類: 作業\n'+(paneOnly?'- 本人: pane\n':'')+'## 作業\ngit status を確認\n',question:'git status を確認',options:['済んだ','できない'],choices:[{id:1,text:'済んだ'},{id:2,text:'できない'}],canAnswer};
 const card={kind:'task',id:'DEMO-101',title:'デモ',workspace:{id:'wD1',number:1},asks:[ask],panes:[{role:'lead',paneId:'wD1:p1',status:'idle'}],badges:[],diagnostics:[],canFocus:true};
 const turn={key:'ask:DEMO-101:1.md',kind:'ask',form:'work',paneOnly,taskId:card.id,askFile:'1.md',title:'デモ',summary:'手作業',question:ask.question,options:ask.options,canAnswer,canFocus:true,workspace:card.workspace,leadPaneId:'wD1:p1'};
 const data={generatedAt:'2026-11-30T00:00:00Z',ledger:{ok:true},alerts:[],drafts:[],columns:[{key:'working',title:'作業中',available:true,cards:[card]}],turns:[turn],canWrite:true};
 if(cos){data.columns[0].cards=[];data.cosAsks={asks:[ask],waiter:{alive:true}};turn.taskId='cos';turn.key='ask:cos:1.md';}
 const requests=[],timers=[];t.mock.method(globalThis,'fetch',async(url,options)=>{requests.push({url,options});return {ok:true,status:201,json:async()=>url==='/api/board'?data:{}};});
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>{timers.push({fn,ms});return timers.length;});t.mock.method(globalThis,'clearTimeout',()=>{});
 const oldDoc=globalThis.document,oldWin=globalThis.window;globalThis.document=doc;globalThis.window={addEventListener(){},getSelection:()=>null};t.after(()=>{if(oldDoc===undefined)delete globalThis.document;else globalThis.document=oldDoc;if(oldWin===undefined)delete globalThis.window;else globalThis.window=oldWin;});
 await import('../public/board.js?stage15='+serial++);await settle();return {nodes,requests,timers,ask};
}
test('本人指定の詳細に案内と主担当の場所があり回答ボタンがない',async t=>{
 const {nodes,requests}=await scenario(t,{paneOnly:true,canAnswer:true});
 assert.ok(!all(nodes.turns).some(n=>n.tagName==='BUTTON'&&['答える','進める'].includes(n.textContent)));
 all(nodes.turns).find(n=>n.tagName==='BUTTON'&&n.textContent==='手順').click();
 assert.ok(nodes['detail-body'].textContent.includes('本人が場所 1 の pane に直接書いて進めます。ボードと CoS からは答えを送れません'));
 assert.equal(all(nodes['answer-form']).filter(n=>n.tagName==='BUTTON').length,0);
 const location=all(nodes.detail).concat(...Object.values(nodes).map(all)).find(n=>n.className?.split(' ').includes('detail-focus'));assert.ok(location);location.click();await settle();
 assert.deepEqual(JSON.parse(requests.find(r=>r.url==='/api/focus').options.body),{workspaceId:'wD1',paneId:'wD1:p1'});
});
test('通常の作業は進めるでフォームを開き一覧の場所も主担当paneに向く',async t=>{
 const {nodes,requests}=await scenario(t);all(nodes.turns).find(n=>n.tagName==='BUTTON'&&n.textContent==='進める').click();
 assert.ok(nodes['answer-form'].textContent.includes('1. 済んだ'));assert.ok(nodes['answer-form'].textContent.includes('2. できない'));
 assert.ok(!nodes['detail-body'].textContent.includes('本人が場所'));
 all(nodes.turns).find(n=>n.tagName==='BUTTON'&&n.textContent==='場所 1 ↗').click();await settle();assert.equal(JSON.parse(requests.find(r=>r.url==='/api/focus').options.body).paneId,'wD1:p1');
});

test('CoS宛ての本人指定でも詳細に場所と主担当paneへのボタンがある',async t=>{
 const {nodes,requests}=await scenario(t,{paneOnly:true,cos:true});
 all(nodes.turns).find(n=>n.tagName==='BUTTON'&&n.textContent==='手順').click();
 assert.ok(nodes['detail-body'].textContent.includes('本人が場所 1 の pane に直接書いて進めます'));
 const location=all(nodes['detail-body']).find(n=>n.className?.split(' ').includes('detail-focus'));assert.ok(location);location.click();await settle();
 assert.deepEqual(JSON.parse(requests.find(r=>r.url==='/api/focus').options.body),{workspaceId:'wD1',paneId:'wD1:p1'});
});
