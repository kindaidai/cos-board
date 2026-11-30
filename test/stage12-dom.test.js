import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
class Node {
 constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};this._text='';}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
 set textContent(text){this.children=[];this._text=String(text);}
 append(...nodes){for(const n of nodes){if(n.parentNode)n.parentNode.children.splice(n.parentNode.children.indexOf(n),1);n.parentNode=this;this.children.push(n);}}
 insertBefore(n,before){n.parentNode=this;this.children.splice(this.children.indexOf(before),0,n);}
 replaceChildren(...nodes){this._text='';this.children=[];this.append(...nodes);}
 contains(n){return n===this||this.children.some(c=>c.contains(n));}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}removeEventListener(){}setAttribute(k,v){this[k]=v;}
 showModal(){this.open=true;}close(){this.open=false;this.fire('close');}getBoundingClientRect(){return {left:10,right:500,top:10,bottom:500};}
 fire(type,extra={}){const event={type,target:this,clientX:20,clientY:20,pointerId:1,stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.stopped=true;},preventDefault(){},...extra};for(const fn of this.listeners[type]??[])fn(event);}
 click(){this.fire('click');}focus(){}
}
const all=n=>[n,...n.children.flatMap(all)];
test('実際のDOM結線で選択・同内容poll・コピー・原文の詳細を守る',async t=>{
 const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','detail-ticket','answer-form'];
 const doc=new Node('document');doc.ownerDocument=doc;doc.hidden=false;doc.createElement=tag=>new Node(tag,doc);
 const nodes=Object.fromEntries(ids.map(id=>[id,doc.createElement('div')]));doc.getElementById=id=>nodes[id];doc.querySelectorAll=selector=>Object.values(nodes).flatMap(all).filter(n=>selector==='[data-since]'?n.dataset.since:selector==='[data-deadline]'?n.dataset.deadline:n.dataset.focusId);
 let currentTime=Date.parse('2026-11-30T00:00:00Z');t.mock.method(Date,'now',()=>currentTime);
 let selection={isCollapsed:true,toString:()=>''},selectedNode;doc.createRange=()=>({selectNodeContents:n=>{selectedNode=n;}});
 const win={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},getSelection:()=>selection};
 selection.removeAllRanges=()=>{};selection.addRange=()=>{};
 const ask={file:'1.md',number:1,title:'相談',body:'# ask/1 相談\n## 問い\n`git status`\n## 選択肢\n1. A\n2. B\n',question:'',options:[],choices:[],canAnswer:false};
 const ticket={key:'DEMO-101',url:'https://tickets.example/browse/DEMO-101'};
 const prs=[{label:'demo-backend#5012',url:'https://github.com/example/demo-backend/pull/5012'},{label:'demo-ui#4101',url:'https://github.com/example/demo-ui/pull/4101'}];
 const card={kind:'task',id:'DEMO-101',title:'**相談** **`git status`**',latestReport:{text:'**準備** `git diff`'},workspace:{id:'wD1',number:1},asks:[ask],panes:[],badges:[],diagnostics:[],canFocus:true,ticket,prs};
 const turn={key:'ask:DEMO-101:1.md',kind:'ask',taskId:card.id,askFile:'1.md',title:'相談',summary:'相談',question:'**本文** `npm test`',options:['**進める**','`gh pr list`'],deadline:'2026-11-30T00:02:00Z',canFocus:true,workspace:card.workspace,label:'D1-1',ticket,prs};
 let data={generatedAt:'2026-11-30T00:00:00Z',ledger:{ok:true},alerts:[],drafts:[],columns:[{key:'working',title:'作業中',available:true,cards:[card]}],turns:[turn],canWrite:true};
 const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push(url);return {ok:true,json:async()=>structuredClone(data)};});
 const timers=[];t.mock.method(globalThis,'setTimeout',(fn,ms)=>{timers.push({fn,ms});return timers.length;});t.mock.method(globalThis,'clearTimeout',()=>{});
 globalThis.document=doc;globalThis.window=win;t.after(()=>{delete globalThis.document;delete globalThis.window;});
 await import('../public/board.js?stage12');const settle=async()=>{for(let i=0;i<8;i++)await tick();};await settle();
 const refresh=async()=>{win.listeners.pageshow();await settle();};
 const heading=all(nodes.board).find(n=>n.tagName==='H3');assert.ok(!/\*\*|`/.test(heading.textContent));assert.ok(heading.textContent.includes('git status'));assert.equal(heading.title,'相談 git status');
 const question=all(nodes.turns).find(n=>n.className==='turn-question');assert.ok(!/\*\*|`/.test(question.textContent));assert.ok(question.textContent.includes('npm test'));
 const summary=all(nodes.board).find(n=>n.className==='card-summary');assert.ok(!/\*\*|`/.test(summary.textContent));
 const article=nodes.board.children[0];data.generatedAt='2026-11-30T00:00:01Z';currentTime+=180000;await refresh();assert.equal(nodes.board.children[0],article);assert.ok(all(nodes.turns).some(n=>n.className==='deadline overdue'&&n.textContent.includes('期限切れ')));
 selection={isCollapsed:false,anchorNode:article,toString:()=> '相談',removeAllRanges(){},addRange(){}};
 data.columns[0].cards[0].title='変更';await refresh();assert.equal(nodes.board.children[0],article);
 selection.isCollapsed=true;doc.fire('selectionchange');assert.notEqual(nodes.board.children[0],article);
 assert.equal(all(nodes.board).filter(n=>n.tagName==='A').length,0);
 assert.equal(all(nodes.turns).filter(n=>n.tagName==='A').length,0);
 const button=all(nodes.turns).find(n=>n.textContent==='全文');button.click();
 assert.ok(all(nodes['detail-body']).some(n=>n.tagName==='CODE'&&n.textContent==='git status'));
 const copy=all(nodes['detail-ticket']).find(n=>n.className==='copy-code');copy.click();await settle();assert.ok(nodes['detail-ticket'].contains(selectedNode));assert.equal(selectedNode.textContent,ticket.url);
 const links=all(nodes['detail-ticket']).filter(n=>n.tagName==='A');
 assert.deepEqual(links.map(n=>n.href),[ticket.url,...prs.map(pr=>pr.url)]);
 for(const link of links){assert.equal(link.target,'_blank');assert.equal(link.rel,'noopener noreferrer');}
 const copies=all(nodes['detail-ticket']).filter(n=>n.className==='copy-code');
 for(let i=0;i<prs.length;i++){assert.ok(links[i+1].textContent.includes(prs[i].label));copies[i+1].click();await settle();assert.equal(selectedNode.textContent,prs[i].url);}
 data.columns[0].cards[0].ticket=null;data.turns[0].ticket=null;await refresh();
 all(nodes.turns).find(n=>n.textContent==='全文').click();
 assert.deepEqual(all(nodes['detail-ticket']).filter(n=>n.tagName==='A').map(n=>n.href),prs.map(pr=>pr.url));
 data.columns[0].cards[0].panes=[{paneId:'wD1:p1',status:'blocked',role:'lead',prompt:{ok:true,text:'  原文\n    二行目',question:'許可',options:[]}}];
 data.turns=[{...turn,key:'pane:wD1:p1',kind:'permission',askFile:null,paneId:'wD1:p1',question:'許可'}];await refresh();
 all(nodes.turns).find(n=>n.textContent==='画面を読む').click();assert.ok(all(nodes['detail-body']).some(n=>n.tagName==='PRE'&&n.textContent==='  原文\n    二行目'));
 assert.ok(!calls.includes('/api/focus'));
});
