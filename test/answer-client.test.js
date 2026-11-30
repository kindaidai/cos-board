import test from 'node:test';
import assert from 'node:assert/strict';
const tokenModule=await import('../public/token.js').catch(()=>null);
const readyClock=()=>({now:(()=>{let n=0;return ()=>n+=400;})(),setTimeout:()=>1,clearTimeout(){}});
const answerModule=await import('../public/answer.js').catch(()=>null);
test('hashのトークンをタブのstorageに保存しURLから消す',()=>{
 assert.ok(tokenModule);const values=new Map(),history=[];const token='a'.repeat(64);
 const storage={setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)};
 const input={location:{hash:'#token='+token,pathname:'/',search:'?x=1'},storage,history:{replaceState:(...args)=>history.push(args)}};
 assert.equal(tokenModule.readToken(input),token);assert.equal(values.get('cos-board-token'),token);assert.equal(history[0][2],'/?x=1');
 assert.equal(tokenModule.readToken({...input,location:{hash:''}}),token);
 assert.equal(tokenModule.readToken({...input,location:{hash:'#token=bad'}}),token);
});
test('storageを使えなくてもhashを除去し、そのタブのメモリで使う',()=>{
 assert.ok(tokenModule);let cleared=false;const token='b'.repeat(64);
 assert.equal(tokenModule.readToken({location:{hash:'#token='+token,pathname:'/'},storage:{setItem(){throw Error();}},history:{replaceState(){cleared=true;}}}),token);assert.equal(cleared,true);
});
test('選択・確定待ち・取消・送信中・完了を管理し二重送信を共有する',async()=>{
 assert.ok(answerModule);let resolve,calls=0;const c=answerModule.createAnswerController({clock:readyClock(),send:async input=>{calls++;assert.deepEqual(input,{choice:2,note:'補足'});return new Promise(r=>{resolve=r;});}});
 assert.equal(c.state.phase,'empty');assert.equal(c.arm(),false);c.select(2,'補足');assert.equal(c.state.phase,'selected');assert.equal(c.arm(),true);assert.equal(c.state.phase,'armed');c.cancel();assert.equal(c.state.phase,'selected');c.arm();const a=c.confirm(),b=c.confirm();assert.equal(a,b);assert.equal(c.state.phase,'sending');await Promise.resolve();resolve({status:201,body:{answer:{}}});await a;assert.equal(calls,1);assert.equal(c.state.phase,'done');await c.confirm();assert.equal(calls,1);
});
test('自由記述の空白だけは送らず、失敗後は確認からやり直せる',async()=>{
 assert.ok(answerModule);const c=answerModule.createAnswerController({clock:readyClock(),send:async()=>{throw Error('通信できません');}});c.select(null,'  ');assert.equal(c.arm(),false);c.select(null,'文章');c.arm();await c.confirm();assert.equal(c.state.phase,'failed');assert.match(c.state.message,/通信できません/);c.cancel();assert.equal(c.state.phase,'selected');
});
test('HTTP応答ごとの文言と先の回答を表示用に返す',()=>{
 assert.ok(answerModule);assert.match(answerModule.answerMessage(201,{}),/記録しました。主担当が受け取ります/);
 assert.match(answerModule.answerMessage(409,{code:'already_answered',answer:{by:'cos',at:'2026-11-30',choiceText:'先の選択'}}),/CoS.*2026-11-30.*先の選択/);
 assert.equal(answerModule.answerMessage(409,{code:'not_answerable',error:'CoS の画面で答えてください'}),'CoS の画面で答えてください');assert.equal(answerModule.answerMessage(500,{error:'保存先を確認してください'}),'保存先を確認してください');
});

test('確定表示から400ms未満は送らず、400ms後だけ確定できる',async()=>{
 let now=0,notify,calls=0;const clock={now:()=>now,setTimeout:fn=>{notify=fn;return 1;},clearTimeout(){}};
 const c=answerModule.createAnswerController({clock,send:async()=>{calls++;return {status:201,body:{}};}});c.select(1);c.arm();
 assert.equal(c.state.confirmReady,false);await c.confirm();assert.equal(calls,0);now=399;await c.confirm();assert.equal(calls,0);now=400;notify();assert.equal(c.state.confirmReady,true);await c.confirm();assert.equal(calls,1);
});
