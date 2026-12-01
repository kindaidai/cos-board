import test from 'node:test';
import assert from 'node:assert/strict';
const tokenModule=await import('../public/token.js').catch(()=>null);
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
const clock = () => {let time=0,notify;return {now:()=>time,setTimeout:fn=>{notify=fn;return 1;},clearTimeout(){},advance(value=400){time=value;if(time>=400)notify();}};};
test('開いて400msは送らず、選択すると補足つきで一度だけ送る',async()=>{
 const timer=clock();let resolve,calls=0;
 const c=answerModule.createAnswerController({clock:timer,send:input=>{calls++;assert.deepEqual(input,{choice:2,note:'補足'});return new Promise(r=>resolve=r);}});
 assert.equal(c.state.ready,false);await c.submit(2,'補足');assert.equal(calls,0);timer.advance(399);await c.submit(2,'補足');assert.equal(calls,0);timer.advance();assert.equal(c.state.ready,true);
 const a=c.submit(2,'補足'),b=c.submit(1);assert.equal(a,b);assert.equal(c.state.phase,'sending');await Promise.resolve();resolve({status:201,body:{}});await a;
 assert.equal(calls,1);assert.equal(c.state.phase,'done');await c.submit(1);assert.equal(calls,1);
});
test('空文は理由を表示し、通信失敗と通常の409は再送できる',async()=>{
 const timer=clock();let calls=0;const c=answerModule.createAnswerController({clock:timer,send:async input=>{assert.equal(input.choice,null);calls++;if(calls===1)throw Error('通信できません');return {status:409,body:{error:'再試行'}};}});timer.advance();
 await c.submit(null,'  ');assert.equal(calls,0);assert.equal(c.state.message,'選択肢を選ぶか、文章を入力してください');
 await c.submit(null,'文章');assert.equal(c.state.phase,'failed');assert.match(c.state.message,/通信できません/);await c.submit(null,'文章');assert.equal(calls,2);assert.equal(c.state.phase,'failed');
});
test('already_answered は再送を止め、CoS の成功文言を出す',async()=>{
 const timer=clock();let calls=0;const c=answerModule.createAnswerController({clock:timer,send:async()=>{calls++;return {status:409,body:{code:'already_answered'}};}});timer.advance();await c.submit(1);await c.submit(2);assert.equal(calls,1);assert.equal(c.state.phase,'done');assert.equal(c.state.succeeded,false);
 assert.equal(answerModule.answerMessage(201,{},'cos'),'記録しました。CoS が受け取ります');
 assert.equal(answerModule.answerMessage(500,{error:'保存先を確認してください'}),'保存先を確認してください');
});

test('409は先に記録された回答の文言を保つ',()=>{
 assert.match(answerModule.answerMessage(409,{code:'already_answered',answer:{by:'cos',at:'2026-11-30',choiceText:'先の選択'}}),/CoS.*2026-11-30.*先の選択/);
 assert.equal(answerModule.answerMessage(409,{code:'not_answerable',error:'CoS の画面で答えてください'}),'CoS の画面で答えてください');
});

test('待ち受けの有無と宛先で記録後の案内を分ける',()=>{
 for(const id of ['DEMO-101','cos'])for(const waiter of ['alive','none']){
 const text=answerModule.answerMessage(201,{waiter},id);
 assert.match(text,waiter==='none'?/待ち受けていない/:/受け取ります/);
 if(id==='cos')assert.match(text,/CoS/);else assert.match(text,/主担当/);
 }
});
