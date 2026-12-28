import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/server/app.js';
import {writeFile,readFile} from 'node:fs/promises';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {setup} from './answer-helpers.js';

const url='https://github.com/o/r/pull/1';
const ask={number:1,state:'waiting',openId:'open',canAnswer:true,merge:{auto:true,merged:true,urls:[url]}};
const board=(...asks)=>({columns:[{cards:[{kind:'task',id:'DEMO-101',asks,prs:[{url:'別'}]}]}]});
function fixture(t,submit,options={}){
  const logs=[],requests=[];
  const server=createApp({answers:{enabled:true,submit},readBoard:()=>board(ask),log:s=>logs.push(s),
    onMergeTargets:urls=>requests.push(urls),onBoard:()=>requests.push('全体'),...options});
  t.after(()=>server.close());
  return {server,logs,requests};
}
test('巡回は対象だけを要求し「済んだ」を一度だけ記録する',async t=>{
  const {args,dir,root}=await setup(t);
  await writeFile(dir+'/1.md','# ask/1 [マージ] r#1\n- 件: 作業の確認\n- 種類: 作業\n## 作業\n'+url);
  const {open}=await openAsk(args);
  let reads=0;
  const {server,logs,requests}=fixture(t,input=>putAnswer({...input,cosRoot:root}),{readBoard:()=>{
    reads++;return board({...ask,openId:open.openId});
  }});
  await server.mergeAutoTick();
  assert.equal(reads,2);
  assert.deepEqual(requests,[[url]]);
  const file=dir+'/1.answer.json',answer=JSON.parse(await readFile(file));
  assert.deepEqual(answer.auto,{reason:'pr-merged',urls:[url]});
  assert.equal(answer.choice,1);
  assert.equal(answer.by,'board');
  assert.match(answer.note,/本人は押していません/);
  await server.mergeAutoTick();
  assert.deepEqual(JSON.parse(await readFile(file)),answer);
  assert.equal(logs.length,1);
  assert.match(logs[0],/board auto=pr-merged$/);
});
test('回答無効・手動・未マージ・読み直し後の変更では保存しない',async t=>{
  for(const [enabled,auto,merged,count] of [[false,true,true,0],[true,false,true,0],[true,true,false,1],[true,true,true,1]]){
    let calls=0,reads=0;
    const {server,requests}=fixture(t,null,{answers:{enabled,submit:()=>calls++},readBoard:()=>++reads===1?board({...ask,merge:{...ask.merge,auto,merged}}):board()});
    await server.mergeAutoTick();
    assert.equal(calls,0);
    assert.equal(requests.length,count);
  }
});
test('invalid は5分後、保存失敗は次回に再試行しログを重ねない',async t=>{
  for(const code of ['invalid','storage']){
    let n=0,time=0;
    const {server,logs}=fixture(t,()=>{n++;return {code,reason:'ask_changed'};},{now:()=>time});
    for(time of [0,299999,300000])await server.mergeAutoTick();
    assert.equal(n,code==='invalid'?2:3);
    assert.equal(logs.length,1);
  }
});
test('終了時に読み直しを待ち、保存しない',async t=>{
  let n=0,reads=0;
  const entered=Promise.withResolvers(),pending=Promise.withResolvers();
  const {server}=fixture(t,()=>n++,{readBoard:()=>{
    if(++reads===1)return board(ask);
    entered.resolve();return pending.promise;
  }});
  const tick=server.mergeAutoTick();
  await entered.promise;
  server.close();
  assert.ok(server.mergeAutoStopped);
  pending.resolve(board(ask));
  await tick;
  assert.equal(n,0);
});

test('設定 off で自動回答用の読み出し自体を止める',async t=>{
  let reads=0;
  const {server}=fixture(t,null,{mergeAutoEnabled:false,readBoard:()=>{reads++;return board(ask);}});
  await server.mergeAutoTick();
  assert.equal(reads,0);
});
test('進行中の保存を待ち、次の札へ進まない',async t=>{
  const started=Promise.withResolvers(),pending=Promise.withResolvers();
  let calls=0;
  const {server}=fixture(t,()=>{calls++;started.resolve();return pending.promise;},
    {readBoard:()=>board(ask,{...ask,number:2})});
  const tick=server.mergeAutoTick();
  await started.promise;
  server.close();
  assert.equal(server.mergeAutoStopped,tick);
  pending.resolve({code:'already'});
  await server.mergeAutoStopped;
  assert.equal(calls,1);
});
