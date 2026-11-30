import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};this.textContent='';this.value='';this.disabled=false;}
 append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}
 addEventListener(type,fn){this.listeners[type]=fn;}removeEventListener(type,fn){if(this.listeners[type]===fn)delete this.listeners[type];}setAttribute(key,value){this[key]=value;}focus(){globalThis.document.activeElement=this;}
 showModal(){this.open=true;}
}
const all=n=>[n,...n.children.flatMap(all)];
const button=(n,text)=>all(n).find(x=>x.tagName==='button'&&x.textContent===text);
let serial=0;
async function scenario(t,canAnswer,canWrite,answerResponse=async()=>({status:201,json:async()=>({answer:{}})})) {
 const nodes=Object.fromEntries(['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','answer-form'].map(id=>[id,new Element('div')]));
 globalThis.document={hidden:false,createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[],addEventListener(){}};
 globalThis.window={addEventListener(){},location:{hash:'#token='+'a'.repeat(64),pathname:'/'},sessionStorage:{setItem(){}},history:{replaceState(){}},getSelection:()=>({isCollapsed:true})};t.after(()=>{delete globalThis.document;delete globalThis.window;});
 const ask={protocol:2,number:1,file:'1.md',title:'質問',question:'選んでください',options:[],choices:[{id:1,text:'はい（推奨）',recommended:true},{id:2,text:'いいえ',recommended:false}],body:'問いの全文',answered:false,canAnswer,openId:'open-1',answerBlocked:canAnswer?null:{code:'no_waiter',reason:'CoS の画面で答えてください'}};
 const turn={key:'ask:DEMO-101:1.md',kind:'ask',taskId:'DEMO-101',askFile:'1.md',label:'D1-1',title:'質問',summary:'質問',options:[],question:'選んでください',workspace:{id:'wD1',number:1},canFocus:false,canAnswer,openId:'open-1'};
 const card={kind:'task',id:'DEMO-101',title:'デモ',area:'',type:'',workspace:turn.workspace,badges:[],asks:[ask],state:'あなた待ち',ledgerState:'作業中',repos:[],prs:[],panes:[],canFocus:false,leadWorking:true};
 const data={canWrite,settings:{answers:'on'},generatedAt:new Date().toISOString(),ledger:{ok:true},alerts:[],drafts:[],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn]};
 let fetches=0,posted;const timers=[];
 let clockTime=Date.now();t.mock.method(Date,'now',()=>clockTime);
 let timerId=0;
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>{fn.ms=ms;fn.timerId=++timerId;timers.push(fn);return timerId;});t.mock.method(globalThis,'clearTimeout',id=>{const index=timers.findIndex(fn=>fn.timerId===id);if(index>=0)timers.splice(index,1);});
 t.mock.method(globalThis,'fetch',async(url,options)=>{if(url==='/api/answer'){posted=JSON.parse(options.body);return answerResponse();}fetches++;assert.equal(options.headers['X-CoS-Board-Token'],'a'.repeat(64));return {ok:true,json:async()=>data};});
 await import(`../public/board.js?answer-test=${canAnswer}-${canWrite}-${serial++}`);for(let i=0;i<8;i++)await tick();
 return {nodes,data,ask,timers,ready(){clockTime+=400;const index=timers.findIndex(fn=>fn.ms===400);if(index>=0)timers.splice(index,1)[0]();},get posted(){return posted;},get fetches(){return fetches;}};
}
for(const canAnswer of [false,true])for(const canWrite of [false,true])test(`答えるの表示は canAnswer=${canAnswer}, canWrite=${canWrite}`,async t=>{
 const f=await scenario(t,canAnswer,canWrite);for(const n of [f.nodes.board,f.nodes.turns])assert.equal(!!button(n,'答える'),canAnswer&&canWrite);
 if(!canAnswer)assert.ok(all(f.nodes.board).some(x=>x.textContent==='CoS の画面で答えてください'));
 if(!canWrite)assert.ok(all(f.nodes.turns).some(x=>x.textContent.includes('--open')));
 if(!canAnswer||!canWrite)return;
 button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});assert.equal(f.nodes.detail.open,true);const form=f.nodes['answer-form'];
 assert.ok(button(form,'1. はい（推奨） ★'));assert.ok(button(form,'2. いいえ'));assert.ok(all(form).some(n=>n.tagName==='textarea'&&n.maxLength===2000));
 button(form,'1. はい（推奨） ★').listeners.click();assert.ok(all(form).some(n=>n.textContent.includes('取り消せません')));assert.ok(all(form).some(n=>n.textContent.includes('主担当が動いています')));assert.equal(button(form,'確定').disabled,true);assert.ok(all(form).find(n=>n.className==='answer-actions').children.includes(button(form,'確定')));
 button(form,'やめる').listeners.click();assert.ok(button(form,'2. いいえ'));
 form.listeners.keydown({key:'2',target:form,preventDefault(){}});assert.ok(button(form,'確定'));
 f.ready();const confirm=button(form,'確定');confirm.listeners.click();confirm.listeners.click();for(let i=0;i<6;i++)await tick();assert.equal(f.posted.choice,2);assert.equal(f.posted.openId,'open-1');assert.ok(all(form).some(n=>n.textContent==='記録しました。主担当が受け取ります'));
});
test('開いたフォームの本文をpollで消さず、回答不可になったら無効にする',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];const textarea=all(form).find(n=>n.tagName==='textarea');textarea.value='入力中';textarea.listeners.input();
 await f.timers.shift()();for(let i=0;i<6;i++)await tick();assert.ok(all(form).includes(textarea));assert.equal(textarea.value,'入力中');
 f.ask.canAnswer=false;await f.timers.shift()();for(let i=0;i<6;i++)await tick();assert.match(f.nodes['detail-stale'].textContent,/もう待ちではありません/);assert.ok(all(form).filter(n=>['button','textarea'].includes(n.tagName)).every(n=>n.disabled));
});

test('閉じた送信中フォームは新しいフォームを上書きしない',async t=>{
 const {mountAnswerForm}=await import('../public/answer-form.js');
 globalThis.document={createElement:tag=>new Element(tag)};t.after(()=>{delete globalThis.document;});
 const container=new Element('form'),ask={choices:[{id:1,text:'一',recommended:false},{id:2,text:'二',recommended:false}]};let resolve;
 const old=mountAnswerForm({container,ask,clock:{now:(()=>{let n=0;return ()=>n+=400;})(),setTimeout:()=>1,clearTimeout(){}},send:()=>new Promise(r=>{resolve=r;})});button(container,'1. 一').listeners.click();button(container,'確定').listeners.click();await tick();
 assert.equal(typeof old.destroy,'function');old.destroy();const current=mountAnswerForm({container,ask,send:async()=>({status:201,body:{}})});t.after(()=>current.destroy());button(container,'2. 二').listeners.click();resolve({status:201,body:{}});await tick();assert.ok(button(container,'確定'));assert.ok(all(container).some(n=>n.textContent==='2. 二'));
});


test('成功済みのダイアログは回答後のpollで待ち解除の注意を出さない',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];
 button(form,'1. はい（推奨） ★').listeners.click();f.ready();button(form,'確定').listeners.click();for(let i=0;i<6;i++)await tick();
 f.ask.canAnswer=false;f.ask.answered=true;f.data.turns=[];
 await f.timers.shift()();for(let i=0;i<6;i++)await tick();assert.equal(f.nodes['detail-stale'].textContent,'');assert.ok(all(form).some(n=>n.textContent==='記録しました。主担当が受け取ります'));
});


test('送信中のpollで出た注意文も、成功した時点で消える',async t=>{
 let respond;const f=await scenario(t,true,true,()=>new Promise(resolve=>{respond=resolve;}));
 button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];button(form,'1. はい（推奨） ★').listeners.click();f.ready();button(form,'確定').listeners.click();for(let i=0;i<6;i++)await tick();
 f.ask.canAnswer=false;f.ask.answered=true;f.data.turns=[];await f.timers.shift()();for(let i=0;i<6;i++)await tick();assert.match(f.nodes['detail-stale'].textContent,/もう待ちではありません/);
 respond({status:201,json:async()=>({answer:{}})});for(let i=0;i<6;i++)await tick();assert.equal(f.nodes['detail-stale'].textContent,'');assert.ok(all(form).some(n=>n.textContent==='記録しました。主担当が受け取ります'));
});

test('回答不可から復帰すると入力を保ったまま操作できる',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];
 let note=all(form).find(n=>n.tagName==='textarea');note.value='書きかけ';note.listeners.input();
 f.ask.canAnswer=false;await f.timers.shift()();for(let i=0;i<6;i++)await tick();assert.equal(note.disabled,true);
 f.ask.canAnswer=true;await f.timers.shift()();for(let i=0;i<6;i++)await tick();note=all(form).find(n=>n.tagName==='textarea');assert.equal(note.disabled,false);assert.equal(note.value,'書きかけ');assert.equal(f.nodes['detail-stale'].textContent,'');
});
test('空の自由記述には一行の理由を示す',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];button(form,'この答えを送る').listeners.click();assert.ok(all(form).some(n=>n.textContent==='選択肢を選ぶか、文章を入力してください'));
});
test('カードの回答不可理由はprotocol2に一行だけ出す',async t=>{
 const f=await scenario(t,false,true);assert.equal(all(f.nodes.board).filter(n=>n.textContent==='CoS の画面で答えてください').length,1);
 f.ask.protocol=1;await f.timers.shift()();for(let i=0;i<6;i++)await tick();assert.equal(all(f.nodes.board).filter(n=>n.textContent==='CoS の画面で答えてください').length,0);
});
