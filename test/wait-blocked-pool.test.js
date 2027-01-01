import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {setup} from './answer-helpers.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';

async function answered(t){
  const {root,args}=await setup(t);
  assert.equal((await openAsk(args)).code,'ok');
  assert.equal((await putAnswer({...args,actor:{role:'cos',session:'cos-session'},choice:1})).code,'ok');
  return root;
}

function run(args,env){
  const child=spawnSync(process.execPath,args,{
    env:{...process.env,...env},encoding:'utf8',timeout:20000,killSignal:'SIGKILL'
  });
  assert.ifError(child.error);
  assert.equal(child.status,0,child.stderr);
  return child.stdout;
}

test('wait は worker 4 本がふさがっても 5 秒以内に答えを返す',async t=>{
  const root=await answered(t);
  const result=JSON.parse(run(['test/fixtures/wait-blocked-pool.js',root],{UV_THREADPOOL_SIZE:'4'}));
  assert.equal(result.blocked,true);
  assert.equal(result.code,0,result.timeout?'5 秒で答えを返さない':JSON.stringify(result));
  assert.match(result.stdout,/^answer\tDEMO-101\t1\t/);
});

test('CLI wait は cos-root の非同期 fs が戻らなくても答えを返す',async t=>{
  const root=await answered(t);
  const env={TEST_COS_ROOT:root,CLAUDE_CODE_SESSION_ID:'lead-session'};
  const preload=['--import','./test/fixtures/hang-async-fs.js'];
  const probe="import {lstat} from 'node:fs/promises'; import {setTimeout as delay} from 'node:timers/promises';"+
    "console.log(await Promise.race([lstat(process.env.TEST_COS_ROOT).then(()=>'done'),delay(200,'blocked')]));";
  assert.equal(run([...preload,'--input-type=module','-e',probe],env).trim(),'blocked');
  const stdout=run([...preload,'bin/cos-answer.js','wait','DEMO-101','--cos-root',root,
    '--owner-pid',String(process.pid),'--interval-ms','10'],env);
  assert.match(stdout,/^answer\tDEMO-101\t1\t/);
});
