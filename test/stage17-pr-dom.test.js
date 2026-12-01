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
import {url,status} from './pr-fixture.js';
test('PR modal refreshes stages and references, supports drafts, selection and old servers',async t=>{
 const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','detail-ticket','answer-form','pane-send-form','permission-actions'];
 const doc=new Node('document');doc.ownerDocument=doc;doc.hidden=false;doc.createElement=tag=>new Node(tag,doc);
 const nodes=Object.fromEntries(ids.map(id=>[id,doc.createElement('div')]));nodes.detail.append(nodes['detail-ticket']);doc.getElementById=id=>nodes[id];doc.querySelectorAll=selector=>Object.values(nodes).flatMap(all).filter(n=>selector==='[data-since]'?n.dataset.since:selector==='[data-deadline]'?n.dataset.deadline:n.dataset.focusId);
 let selection={isCollapsed:true,toString:()=>''};const win={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},getSelection:()=>selection};
 const card={kind:'task',id:'DEMO-1',title:'実装',asks:[],panes:[],badges:[],diagnostics:[],canFocus:false,prs:[{label:'demo-backend#12',url}]};
 let data={generatedAt:'2026-12-01T00:00:00Z',ledger:{ok:true},alerts:[],drafts:[],columns:[{key:'working',title:'作業中',available:true,cards:[card]}],turns:[],prStages:[{url,read:'ok',checkedAt:'2026-12-01T00:00:00Z',github:status(),settled:true,stage:'mergeable',blockers:[]}]};
 t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>structuredClone(data)}));t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
 globalThis.document=doc;globalThis.window=win;t.after(()=>{delete globalThis.document;delete globalThis.window;});
 const settle=async()=>{for(let i=0;i<8;i++)await tick();};const refresh=async()=>{win.listeners.pageshow();await settle();};
 await import('../public/board.js?stage17');await settle();
 const button=()=>all(nodes.board).find(n=>n.tagName==='BUTTON'&&n.textContent==='PR 1 件 · マージできる 1');assert.ok(button());button().click();
 assert.equal(nodes.detail.open,true);assert.equal(nodes['detail-title'].textContent,'PR の段階');assert.equal(nodes['detail-body'].textContent,'');assert.equal(nodes['answer-form'].textContent,'');assert.equal(nodes['pane-send-form'].textContent,'');assert.match(nodes['detail-ticket'].textContent,/マージできる/);
 const original=nodes['detail-ticket'].children[0];await refresh();assert.equal(nodes['detail-ticket'].children[0],original);
 selection={isCollapsed:false,anchorNode:original,toString:()=> 'PR'};
 data.prStages[0]={...data.prStages[0],stage:'blocked',blockers:['ci-failure'],github:status({ci:'failure'})};await refresh();assert.equal(nodes['detail-ticket'].children[0],original);
 selection.isCollapsed=true;doc.fire('selectionchange');assert.match(nodes['detail-ticket'].textContent,/settle 済み・まだマージできない/);assert.match(nodes['detail-ticket'].textContent,/CI が失敗/);
 card.prs.push({label:'demo-backend#13',url:url.replace('12','13')});await refresh();assert.equal(all(nodes['detail-ticket']).filter(n=>n.tagName==='A').length,2);
 card.prs.shift();await refresh();assert.equal(all(nodes['detail-ticket']).filter(n=>n.tagName==='A').length,1);
 data.columns[0].cards=[];await refresh();assert.equal(nodes['detail-stale'].textContent,'このタスクはもうありません');
 nodes.detail.close();data.drafts=[card];await refresh();all(nodes.drafts).find(n=>n.tagName==='BUTTON'&&n.textContent==='PR 1 件').click();assert.equal(nodes['detail-title'].textContent,'PR の段階');
 delete data.prStages;await refresh();assert.ok(!nodes['detail-ticket'].textContent.includes('GitHub'));assert.equal(all(nodes['detail-ticket']).filter(n=>n.tagName==='A').length,1);
});
