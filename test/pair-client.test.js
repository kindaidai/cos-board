import test from 'node:test';import assert from 'node:assert/strict';import {createPoller} from '../public/poller.js';
import {slackView} from '../public/slack-view.js';
const api=await import('../public/pair.js').catch(()=>null);
test('登録状態は純粋に遷移し、再登録要求は古い完了を無効化する',()=>{
  assert.ok(api,'pair の状態遷移が必要');const initial={phase:'ready',generation:0,error:''};
  const required=api.pairTransition(initial,{type:'required'});assert.deepEqual(initial,{phase:'ready',generation:0,error:''});assert.equal(required.phase,'required');assert.equal(required.generation,1);
  const submitting=api.pairTransition(required,{type:'submit'});assert.equal(submitting.phase,'submitting');
  const failed=api.pairTransition(submitting,{type:'failed',generation:1,error:'期限切れ'});assert.equal(failed.phase,'required');assert.equal(failed.error,'期限切れ');
  const invalidated=api.pairTransition(submitting,{type:'required'});assert.deepEqual(api.pairTransition(invalidated,{type:'paired',generation:1}),invalidated);
  assert.equal(api.pairTransition(submitting,{type:'paired',generation:1}).phase,'ready');
});
test('remote poll は10秒間隔・15秒timeout、local の既定は保持',async()=>{
  assert.ok(api);assert.deepEqual(api.pollSettings('board.example.ts.net'),{remote:true,interval:10000,timeout:15000});assert.deepEqual(api.pollSettings('localhost'),{remote:false,interval:1000,timeout:5000});
  let resolve;const timers=[],errors=[];const clock={setTimeout(fn,ms){const item={fn,ms};timers.push(item);return item;},clearTimeout(item){const index=timers.indexOf(item);if(index>=0)timers.splice(index,1);}};
  const poller=createPoller({...api.pollSettings('board.example.ts.net'),clock,fetchBoard:()=>new Promise(r=>{resolve=r;}),onData:()=>{},onError:e=>errors.push(e)});
  const pending=poller.resume();await Promise.resolve();assert.equal(timers[0].ms,15000);timers[0].fn();await pending;assert.match(errors[0].message,/15秒/);assert.ok(timers.some(t=>t.ms===10000));poller.pause();
});
test('remote の Slack 閲覧モードで local の開き直しを案内しない',()=>{
  const view=slackView({ok:true,items:[],canMark:true,markBlocked:null,problems:[],problemCount:0},{now:Date.now(),canWrite:false,via:'remote'});assert.doesNotMatch(view.blocked,/--open/);assert.match(view.blocked,/閲覧/);
});
