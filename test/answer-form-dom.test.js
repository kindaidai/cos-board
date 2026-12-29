import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};this.textContent='';this.value='';this.disabled=false;}
 append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}
 addEventListener(type,fn){this.listeners[type]=fn;}removeEventListener(type,fn){if(this.listeners[type]===fn)delete this.listeners[type];}setAttribute(key,value){this[key]=value;}focus(){globalThis.document.activeElement=this;}
 showModal(){this.open=true;}
 close(){this.open=false;this.listeners.close?.();}
 getBoundingClientRect(){return {left:10,right:100,top:10,bottom:100};}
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
 if(!canAnswer)assert.ok(!all(f.nodes.board).some(x=>x.textContent==='CoS の画面で答えてください'));
 if(!canWrite)assert.ok(button(f.nodes.turns,'開き直す'));
 if(!canAnswer||!canWrite)return;
 button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});assert.equal(f.nodes.detail.open,true);const form=f.nodes['answer-form'];
 assert.ok(button(form,'1. はい（推奨） ★'));assert.ok(button(form,'2. いいえ'));assert.ok(all(form).some(n=>n.tagName==='textarea'&&n.maxLength===2000));
 assert.equal(button(form,'1. はい（推奨） ★').disabled,true);f.ready();
 assert.ok(all(form).some(n=>n.textContent.includes('取り消せません')));assert.ok(all(form).some(n=>n.textContent.includes('主担当が動いています')));assert.equal(button(form,'確定'),undefined);assert.equal(button(form,'やめる'),undefined);
 form.listeners.keydown({key:'2',target:form,preventDefault(){}});assert.equal(document.activeElement,button(form,'2. いいえ'));assert.equal(f.posted,undefined);
 const choice=button(form,'2. いいえ');choice.listeners.click();choice.listeners.click();for(let i=0;i<6;i++)await tick();assert.equal(f.posted.choice,2);assert.equal(f.posted.openId,'open-1');assert.ok(all(form).some(n=>n.textContent==='記録しました。主担当が受け取ります'));
 assert.equal(f.nodes.detail.open,true);f.timers.filter(fn=>fn.ms===1000).at(-1)();assert.equal(f.nodes.detail.open,false);
});
test('開いたフォームの本文をpollで消さず、回答不可になったら無効にする',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];f.ready();const textarea=all(form).find(n=>n.tagName==='textarea');textarea.value='入力中';textarea.listeners.input();
 await f.timers.splice(f.timers.findIndex(fn=>fn.ms===1000),1)[0]();for(let i=0;i<6;i++)await tick();assert.ok(all(form).includes(textarea));assert.equal(textarea.value,'入力中');
 f.ask.canAnswer=false;await f.timers.splice(f.timers.findIndex(fn=>fn.ms===1000),1)[0]();for(let i=0;i<6;i++)await tick();assert.match(f.nodes['detail-stale'].textContent,/もう待ちではありません/);assert.ok(all(form).filter(n=>['button','textarea'].includes(n.tagName)).every(n=>n.disabled));
});

test('成功済みのダイアログは回答後のpollで待ち解除の注意を出さない',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];
 f.ready();button(form,'1. はい（推奨） ★').listeners.click();for(let i=0;i<6;i++)await tick();
 f.ask.canAnswer=false;f.ask.answered=true;f.data.turns=[];
 await f.timers.splice(f.timers.findIndex(fn=>fn.ms===1000),1)[0]();for(let i=0;i<6;i++)await tick();assert.equal(f.nodes['detail-stale'].textContent,'');assert.ok(all(form).some(n=>n.textContent==='記録しました。主担当が受け取ります'));
});


test('送信中のpollで出た注意文も、成功した時点で消える',async t=>{
 let respond;const f=await scenario(t,true,true,()=>new Promise(resolve=>{respond=resolve;}));
 button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];f.ready();button(form,'1. はい（推奨） ★').listeners.click();for(let i=0;i<6;i++)await tick();
 f.ask.canAnswer=false;f.ask.answered=true;f.data.turns=[];await f.timers.splice(f.timers.findIndex(fn=>fn.ms===1000),1)[0]();for(let i=0;i<6;i++)await tick();assert.match(f.nodes['detail-stale'].textContent,/もう待ちではありません/);
 respond({status:201,json:async()=>({answer:{}})});for(let i=0;i<6;i++)await tick();assert.equal(f.nodes['detail-stale'].textContent,'');assert.ok(all(form).some(n=>n.textContent==='記録しました。主担当が受け取ります'));
});

test('回答不可から復帰すると入力を保ったまま操作できる',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];
 f.ready();let note=all(form).find(n=>n.tagName==='textarea');note.value='書きかけ';note.listeners.input();
 f.ask.canAnswer=false;await f.timers.splice(f.timers.findIndex(fn=>fn.ms===1000),1)[0]();for(let i=0;i<6;i++)await tick();assert.equal(note.disabled,true);
 f.ask.canAnswer=true;await f.timers.splice(f.timers.findIndex(fn=>fn.ms===1000),1)[0]();for(let i=0;i<6;i++)await tick();note=all(form).find(n=>n.tagName==='textarea');assert.equal(note.disabled,false);assert.equal(note.value,'書きかけ');assert.equal(f.nodes['detail-stale'].textContent,'');
});
test('空の自由記述には一行の理由を示す',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});const form=f.nodes['answer-form'];f.ready();button(form,'この答えを送る').listeners.click();assert.ok(all(form).some(n=>n.textContent==='選択肢を選ぶか、文章を入力してください'));
});
test('カードにはprotocolを問わず回答不可理由を出さない',async t=>{
 const f=await scenario(t,false,true);assert.equal(all(f.nodes.board).filter(n=>n.textContent==='CoS の画面で答えてください').length,0);
 f.ask.protocol=1;await f.timers.splice(f.timers.findIndex(fn=>fn.ms===1000),1)[0]();for(let i=0;i<6;i++)await tick();assert.equal(all(f.nodes.board).filter(n=>n.textContent==='CoS の画面で答えてください').length,0);
});

const gesture=(dialog,down,up)=>{
 dialog.listeners.pointerdown({target:dialog,pointerId:1,clientX:down,clientY:down});
 dialog.listeners.pointerup({target:dialog,pointerId:1,clientX:up,clientY:up});
};
test('内側から外側へ離しても閉じず、外側で押して離すと閉じる（全文も同じ）',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});
 gesture(f.nodes.detail,20,0);assert.equal(f.nodes.detail.open,true);gesture(f.nodes.detail,0,20);assert.equal(f.nodes.detail.open,true);
 gesture(f.nodes.detail,0,0);assert.equal(f.nodes.detail.open,false);assert.equal(f.posted,undefined);
 button(f.nodes.turns,'全文').listeners.click({stopPropagation(){}});gesture(f.nodes.detail,0,0);assert.equal(f.nodes.detail.open,false);
});
test('送信中の外側操作では閉じず、409では自動で閉じない',async t=>{
 let respond;const f=await scenario(t,true,true,()=>new Promise(r=>respond=r));button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});f.ready();
 const form=f.nodes['answer-form'];button(form,'1. はい（推奨） ★').listeners.click();await tick();gesture(f.nodes.detail,0,0);assert.equal(f.nodes.detail.open,true);assert.ok(all(form).filter(n=>['button','textarea'].includes(n.tagName)).every(n=>n.disabled));
 respond({status:409,json:async()=>({code:'already_answered',error:'答え済み'})});await tick();await tick();assert.equal(f.nodes.detail.open,true);assert.ok(all(form).filter(n=>n.tagName==='button').every(n=>n.disabled));
});
test('補足は問いとopenIdごとに保存し、成功すると破棄する',async t=>{
 const f=await scenario(t,true,true);const open=()=>button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});const note=()=>all(f.nodes['answer-form']).find(n=>n.tagName==='textarea');
 open();note().value='補足あり';note().listeners.input();f.nodes.detail.close();open();assert.equal(note().value,'補足あり');
 f.nodes.detail.close();const turn=f.data.turns[0];turn.key='ask:DEMO-101:2.md';turn.askFile='2.md';f.ask.file='2.md';open();assert.equal(note().value,'');
 f.nodes.detail.close();turn.key='ask:DEMO-101:1.md';turn.askFile='1.md';f.ask.file='1.md';f.ask.openId='open-2';open();assert.equal(note().value,'');f.nodes.detail.close();f.ask.openId='open-1';open();assert.equal(note().value,'補足あり');
 f.ready();button(f.nodes['answer-form'],'1. はい（推奨） ★').listeners.click();await tick();await tick();assert.equal(f.posted.note,'補足あり');f.nodes.detail.close();open();assert.equal(note().value,'');
});
test('自由記述を一度で送り、textareaでは数字キーを奪わない',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});f.ready();const form=f.nodes['answer-form'],note=all(form).find(n=>n.tagName==='textarea');
 note.value='文章のみ';note.listeners.input();note.focus();form.listeners.keydown({key:'1',target:note,preventDefault(){assert.fail('入力を奪わない');}});assert.equal(document.activeElement,note);
 button(form,'この答えを送る').listeners.click();await tick();assert.equal(f.posted.choice,null);assert.equal(f.posted.note,'文章のみ');
});

test('送信中に閉じても成功した補足は破棄し、新しいフォームを書き換えない',async t=>{
 let respond;const f=await scenario(t,true,true,()=>new Promise(r=>respond=r));const open=()=>button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
 open();const form=f.nodes['answer-form'],note=all(form).find(n=>n.tagName==='textarea');note.value='送信する補足';note.listeners.input();f.ready();button(form,'1. はい（推奨） ★').listeners.click();await tick();
 f.nodes.detail.close();open();const current=all(form).find(n=>n.tagName==='textarea');respond({status:201,json:async()=>({})});await tick();await tick();assert.ok(all(form).includes(current));assert.equal(f.nodes.detail.open,true);
 f.nodes.detail.close();open();assert.equal(all(form).find(n=>n.tagName==='textarea').value,'');
});
test('通常の失敗は入力を保って再送できる',async t=>{
 let calls=0;const f=await scenario(t,true,true,async()=>{calls++;return {status:500,json:async()=>({error:'保存できません'})};});button(f.nodes.board,'答える').listeners.click({stopPropagation(){}});f.ready();
 const form=f.nodes['answer-form'];button(form,'2. いいえ').listeners.click();await tick();assert.ok(all(form).some(n=>n.textContent==='保存できません'));assert.equal(button(form,'2. いいえ').disabled,false);assert.equal(f.nodes.detail.open,true);
 button(form,'2. いいえ').listeners.click();await tick();assert.equal(calls,2);
});

test('補足を復元したら文章で答える欄を開いて内容と注意を見せる',async t=>{
 const f=await scenario(t,true,true),open=()=>button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
 open();const form=f.nodes['answer-form'];
 assert.equal(Boolean(all(form).find(n=>n.tagName==='details').open),false);
 const note=all(form).find(n=>n.tagName==='textarea');note.value='復元する補足';note.listeners.input();
 f.nodes.detail.close();open();
 assert.equal(all(form).find(n=>n.tagName==='details').open,true);
 assert.equal(all(form).find(n=>n.tagName==='textarea').value,'復元する補足');
 assert.equal(all(form).find(n=>n.tagName==='small').textContent,'押すと補足も一緒に記録され、取り消せません');
});
test('補足の入力と削除で注意文だけが切り替わり、入力欄とフォーカスを保つ',async t=>{
 const f=await scenario(t,true,true);button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
 const form=f.nodes['answer-form'],details=all(form).find(n=>n.tagName==='details'),note=all(form).find(n=>n.tagName==='textarea'),warning=all(form).find(n=>n.tagName==='small');
 assert.equal(warning.textContent,'押すとすぐ記録され、取り消せません');
 details.open=true;note.focus();note.value='入力した補足';note.listeners.input();
 assert.equal(warning.textContent,'押すと補足も一緒に記録され、取り消せません');
 assert.ok(all(form).includes(note));assert.equal(document.activeElement,note);assert.equal(details.open,true);
 note.value='';note.listeners.input();assert.equal(warning.textContent,'押すとすぐ記録され、取り消せません');
 assert.ok(all(form).includes(warning));assert.equal(document.activeElement,note);assert.equal(details.open,true);
 f.nodes.detail.close();button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
 assert.equal(Boolean(all(form).find(n=>n.tagName==='details').open),false);
});

test('待ち受けなしの注意を回答前に表示する',async t=>{
 const f=await scenario(t,true,true);f.data.columns[0].cards[0].waiter={alive:false};
 button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
 assert.ok(all(f.nodes['answer-form']).some(n=>n.textContent==='主担当は待ち受けていません。記録すると、CoS が知らせて受け取らせます'));
});

test('回答の選択肢に最長幅の区分を付ける',async t=>{
 const f=await scenario(t,true,true);
 f.ask.choices[1].text='長'.repeat(41);
 button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
 assert.equal(all(f.nodes['answer-form']).find(n=>n.className==='answer-choices').dataset.size,'long');
});
