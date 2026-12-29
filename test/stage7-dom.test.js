import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};this.textContent='';this.value='';this.disabled=false;}
 append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}
 addEventListener(type,fn){this.listeners[type]=fn;}removeEventListener(type,fn){if(this.listeners[type]===fn)delete this.listeners[type];}setAttribute(key,value){this[key]=value;}focus(){document.activeElement=this;}showModal(){this.open=true;}
}
const all=n=>[n,...n.children.flatMap(all)];
const button=(n,text)=>all(n).find(x=>x.tagName==='button'&&x.textContent===text);
test('CoS の行は札と答えるを出し、詳細から cos として送信し、poll 後も入力を保つ',async t=>{
 const nodes=Object.fromEntries(['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-subject','detail-title','detail-subtitle','detail-body','detail-stale','answer-form'].map(id=>[id,new Element('div')]));
 globalThis.document={hidden:false,createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[],addEventListener(){}};
 globalThis.window={addEventListener(){},location:{hash:'#token='+'a'.repeat(64),pathname:'/'},sessionStorage:{setItem(){}},history:{replaceState(){}},getSelection:()=>({isCollapsed:true})};t.after(()=>{delete globalThis.document;delete globalThis.window;});
 const ask={protocol:2,number:1,file:'1.md',title:'質問',question:'選んでください',options:[],choices:[{id:1,text:'はい',recommended:false},{id:2,text:'いいえ',recommended:false}],body:'CoS の確認の全文',answered:false,canAnswer:true,openId:'open-1',answerBlocked:null};
 const turn={key:'ask:cos:1.md',kind:'ask',taskId:'cos',askFile:'1.md',label:'cos-1',subject:'配布の件',title:'CoS の確認',summary:'質問',options:[],question:'選んでください',workspace:{id:'wC1',number:1},canFocus:true,canAnswer:true,openId:'open-1'};
 const data={cosAsks:{asks:[ask],error:null,needsCheck:null,waiter:{alive:true}},canWrite:true,settings:{answers:'on'},generatedAt:new Date().toISOString(),ledger:{ok:true},alerts:[],drafts:[],columns:[],turns:[turn]};
 let posted,time=Date.now(),id=0;const timers=[];
 t.mock.method(Date,'now',()=>time);
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>{timers.push({fn,ms,id:++id});return id;});t.mock.method(globalThis,'clearTimeout',value=>{const at=timers.findIndex(t=>t.id===value);if(at>=0)timers.splice(at,1);});
 t.mock.method(globalThis,'fetch',async(url,options)=>{if(url==='/api/answer'){posted=JSON.parse(options.body);return {status:201,json:async()=>({answer:{}})};}return {ok:true,json:async()=>data};});
 await import('../public/board.js?stage7');for(let i=0;i<8;i++)await tick();
 assert.ok(all(nodes.turns).some(n=>n.textContent==='質問'));assert.ok(all(nodes.turns).some(n=>n.textContent==='【cos-1】 · CoS の確認 · 場所 1'));assert.ok(button(nodes.turns,'答える'));assert.equal(nodes.board.children.length,0);
 button(nodes.turns,'答える').listeners.click({stopPropagation(){}});assert.equal(nodes['detail-subject'].textContent,'配布の件');assert.ok(all(nodes['detail-body']).some(n=>n.textContent==='CoS の確認の全文'));assert.match(nodes['detail-subtitle'].textContent,/^CoS の確認 · cos-1/);
 const form=nodes['answer-form'];time+=400;timers.splice(timers.findIndex(t=>t.ms===400),1)[0].fn();ask.canAnswer=false;
 const poll=()=>timers.splice(timers.findIndex(t=>t.ms===1000),1)[0].fn();await poll();for(let i=0;i<6;i++)await tick();assert.equal(button(form,'1. はい').disabled,true);
 ask.canAnswer=true;await poll();for(let i=0;i<6;i++)await tick();assert.equal(button(form,'1. はい').disabled,false);
 button(form,'1. はい').listeners.click();for(let i=0;i<6;i++)await tick();
 assert.ok(all(form).some(n=>n.textContent==='記録しました。CoS が受け取ります'));
 assert.deepEqual(posted,{taskId:'cos',ask:1,openId:'open-1',choice:1,note:''});
});
