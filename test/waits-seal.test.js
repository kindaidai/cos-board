import test from 'node:test';
import assert from 'node:assert/strict';

import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {run} from '../bin/cos-waits.js';

const header='## 進行中\n| ID | 状態 | PR |\n| --- | --- | --- |\n';
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'waits-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=name=>join(dir,name);
 const write=(name,data)=>writeFileSync(path(name),data);
 mkdirSync(path('waits'));
 write('ledger.md',header+'| task-a | 作業中 | app#12 |\n');
 let time=Date.parse('2026-01-04T12:00:00Z');
 const call=(args,deps={})=>run([...args,'--cos-root',dir,'--state-dir',path('state')],{now:()=>time,...deps});
 return {path,write,call,tick:ms=>time+=ms};
}

const url='https://github.com/acme/app/pull/12';
const report='tasks/task-a/report.log';
const request='1\t2026-01-01T10:00:00Z\t1\tneed-external\tp\tレビュー '+url+'\n';
const done='2\t2026-01-02T10:00:00Z\t2\tdone\tp\tok\n';
const seal=['seal','task-a'],none=['none','task-a','--note','なし'];
function start(t){
 const tools=setup(t);
 mkdirSync(tools.path('tasks/task-a'),{recursive:true});
 tools.write('waits/config.json',JSON.stringify({owners:['acme'],gateSince:'2025-01-01T00:00:00Z'}));
 return tools;
}
test('依頼 1 のレビュー待ち → 依頼 2 の done → seal → archive 後も見張る',async t=>{
 const {call,path,write}=start(t);
 write(report,request+done);
 assert.equal((await call(seal)).code,0);
 assert.equal((await call(seal)).code,0);
 const log=readFileSync(path('waits/log.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(log.map(e=>e.op),['add','seal','seal']);
 assert.equal(log[0].since,'2026-01-01T10:00:00.000Z');
 assert.equal(log[0].origin,'auto');
 assert.deepEqual(log[1].carried,[log[0].id]);
 write('ledger.md',header);
 mkdirSync(path('archive/tasks'),{recursive:true});
 renameSync(path('tasks/task-a'),path('archive/tasks/task-a-2'));
 mkdirSync(path('state/waits'),{recursive:true});
 const started=Date.parse('2026-01-04T12:00Z');
 for(const requests of [0,1]){
  write('state/waits/facts.json',JSON.stringify({started,prs:{[url]:{okAt:started,state:'OPEN',mine:true,draft:false,requests,review:0}}}));
  const out=await call(['check']);
  assert.equal(out.stdout.trim().split('\n').length,1);
  assert.equal(out.stdout.split('\t')[0],requests?'wait-stale':'pr-no-reviewer');
 }
});
test('報告なしと壊れた報告は 2、宣言なしと古い宣言は 1、再利用した ID に seal は効かない',async t=>{
 const {call,write,tick,path}=start(t);
 assert.equal((await call(seal)).code,2);
 write(report,'?');
 assert.equal((await call(seal)).code,2);
 write(report,done);
 assert.equal((await call(seal)).code,1);
 assert.equal((await call(none)).code,0);
 assert.equal((await call(seal)).code,0);
 const next='3\t2026-01-04T12:01:00Z\t3\tneed-user\tp\t?\n';
 tick(120000);
 write(report,done+next);
 assert.equal((await call(seal)).code,1);
 write(report,next.replace('need-user','working'));
 assert.equal((await call(seal)).code,1);
 mkdirSync(path('archive/tasks'),{recursive:true});
 renameSync(path('tasks/task-a'),path('archive/tasks/task-a'));
 write('ledger.md',header);
 assert.match((await call(['check'])).stdout,/wait-unregistered\ttask-a\t/);
});
test('報告に URL がなければ PR 欄を使い、note は無視',async t=>{
 const {call,write,path}=start(t);
 write(report,request.replace(url,'')+done.replace('2\tdone','1\tnote'));
 assert.equal((await call(seal)).code,0);
 assert.equal(JSON.parse(readFileSync(path('waits/log.jsonl'),'utf8').split('\n')[0]).url,url);
});
