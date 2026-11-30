import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as contract from '../src/contract.js';
import { createApp } from '../src/server/app.js';

const changed='CoS の判定表が変わりました（SKILL.md の『1. 同期する』）。cos-board の判定を突き合わせてください';
test('監視結果を2種類の固定文言にし、絶対パスや任意の理由を表示しない',()=>{
  assert.equal(typeof contract.skillWarning,'function');
  assert.equal(contract.skillWarning({ok:true}),null);
  assert.equal(contract.skillWarning({ok:false,kind:'changed',section:'1. 同期する'}),changed);
  for(const reason of ['ファイルが無い','通常のファイルでない','節が無い','読み取りエラー']) {
    assert.equal(contract.skillWarning({ok:false,kind:'unreadable',reason}),`CoS のスキルを読めません（${reason}）`);
  }
  assert.equal(contract.skillWarning({ok:false,kind:'unreadable',reason:'/private/secret/SKILL.md'}),'CoS のスキルを読めません（読み取りエラー）');
});
test('HTTPは監視結果ごとに画面文言を変え、ボードのキャッシュを汚さない',async t=>{
  let status={ok:true},reads=0;const base={alerts:[]};
  const server=createApp({readBoard:async()=>{reads++;return base;},now:()=>0,herdr:{},checkSkill:async()=>status});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url=`http://127.0.0.1:${server.address().port}/api/board`;
  const get=async()=>(await fetch(url)).json();
  assert.deepEqual((await get()).alerts,[]);
  status={ok:false,kind:'changed',section:'1. 同期する'};
  assert.deepEqual((await get()).alerts,[{level:'warn',message:changed}]);
  for(const reason of ['ファイルが無い','通常のファイルでない','節が無い','読み取りエラー']) {
    status={ok:false,kind:'unreadable',reason};
    assert.deepEqual((await get()).alerts,[{level:'warn',message:`CoS のスキルを読めません（${reason}）`}]);
  }
  status={ok:true};assert.deepEqual((await get()).alerts,[]);
  assert.equal(reads,1);assert.deepEqual(base.alerts,[]);
});
