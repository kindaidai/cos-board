import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readSources } from '../src/io/read-sources.js';
import { createHerdr } from '../src/io/herdr-cli.js';
import { createApp } from '../src/server/app.js';
import { buildBoard } from '../src/judge/build-board.js';
import { fixtureDirectory, fakeHerdr, readCalls } from './helpers.js';
const cacheModule = await import('../src/io/screen-cache.js').catch(()=>({}));
const agents = count => Array.from({length:count},(_,i)=>({workspace_id:'w1C8',pane_id:`w1C8:p${i+1}`,agent:'claude',agent_status:'blocked',state_change_seq:1}));
async function setup(t,count=3) {
  assert.equal(typeof cacheModule.createScreenCache,'function');
  const f=await fixtureDirectory(t), rows=agents(count);
  const env={...f.env,FAKE_HERDR_AGENTS:JSON.stringify({result:{agents:rows}})};
  const herdr=createHerdr({path:fakeHerdr,env});
  const screenCache=cacheModule.createScreenCache();
  let now=0;
  const setNow=value=>{now=value;};
  const read=()=>readSources({cosRoot:f.root,herdr,screenCache,now:new Date(now)});
  const update=()=>{env.FAKE_HERDR_AGENTS=JSON.stringify({result:{agents:rows}});};
  const reads=async()=> (await readCalls(f.calls)).filter(c=>c[0]==='agent' && c[1]==='read');
  return {read,reads,rows,update,env,setNow};
}
test('APIの1秒キャッシュを越えて5回取得してもblocked3件は3回だけ読む',async t=>{
  const s=await setup(t); let now=0;
  const server=createApp({readBoard:async()=>buildBoard(await s.read(),new Date()),now:()=>now});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  for(let i=0;i<5;i++) {
    now=i*1001;s.setNow(now);
    const response=await fetch(`http://127.0.0.1:${server.address().port}/api/board`);
    assert.equal(response.status,200); assert.equal((await response.json()).refreshSeconds,1);
  }
  assert.equal((await s.reads()).length,3);
  s.rows[1].state_change_seq=2;s.update();await s.read();
  assert.deepEqual((await s.reads()).map(c=>c[2]).sort(),['w1C8:p1','w1C8:p2','w1C8:p2','w1C8:p3']);
});
test('失敗は保存せず、blockedを抜けたpaneとseq不明のpaneは再度読む',async t=>{
  const s=await setup(t,1);
  s.env.FAKE_HERDR_READ_FAIL='1'; await s.read();
  delete s.env.FAKE_HERDR_READ_FAIL; assert.equal((await s.read()).prompts['w1C8:p1'].ok,true);
  assert.equal((await s.reads()).length,2);
  s.rows[0].agent_status='idle';s.update();await s.read();
  s.rows[0].agent_status='blocked';s.update();await s.read();
  assert.equal((await s.reads()).length,3);
  delete s.rows[0].state_change_seq;s.update();await s.read();await s.read();
  assert.equal((await s.reads()).length,5);
});
test('キャッシュヒットは1取得8回の読み取り上限を消費しない',async t=>{
  const s=await setup(t,9);
  let result=await s.read();assert.equal((await s.reads()).length,8);
  assert.equal(result.prompts['w1C8:p9'].ok,false);
  result=await s.read();assert.equal((await s.reads()).length,9);
  assert.equal(result.prompts['w1C8:p9'].ok,true);
});
test('screenCache省略時は同じseqでも毎回読む',async t=>{
  const f=await fixtureDirectory(t);
  const herdr=createHerdr({path:fakeHerdr,env:{...f.env,FAKE_HERDR_AGENTS:JSON.stringify({result:{agents:agents(1)}})}});
  await readSources({cosRoot:f.root,herdr});await readSources({cosRoot:f.root,herdr});
  assert.equal((await readCalls(f.calls)).filter(c=>c[1]==='read').length,2);
});

test('同じseqでも取得から5秒で読み直し、ヒットでは期限を延長しない',async t=>{
  const s=await setup(t,1);
  await s.read();
  s.setNow(4999);await s.read();assert.equal((await s.reads()).length,1);
  s.setNow(5000);await s.read();assert.equal((await s.reads()).length,2);
  s.setNow(9999);await s.read();assert.equal((await s.reads()).length,2);
  s.setNow(10000);await s.read();assert.equal((await s.reads()).length,3);
});
test('画面の期限はpaneごとの最後の取得時刻で判定する',async t=>{
  const s=await setup(t,2);await s.read();
  s.setNow(2000);s.rows[1].state_change_seq=2;s.update();await s.read();
  s.setNow(5000);await s.read();
  assert.deepEqual((await s.reads()).map(c=>c[2]).sort(),['w1C8:p1','w1C8:p1','w1C8:p2','w1C8:p2']);
});
