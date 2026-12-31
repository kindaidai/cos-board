import test from 'node:test';
import assert from 'node:assert/strict';

import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,renameSync,symlinkSync} from 'node:fs';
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
for(const owners of [['acme'],['acme','other']]){
 for(const [ref,n] of [['PR #12',12],['#12',12],['app#13',13],['acme/tools#14',14]]){
  test('owners '+owners.length+' 件で '+ref+' のレビュー待ちだけを写す',async t=>{
   const {call,write,path}=start(t);
   write('waits/config.json',JSON.stringify({owners,repoAliases:{app:'acme/app'}}));
   write('ledger.md',header+'| task-a | 作業中 | app#12 app#15 |\n');
   write(report,request.replace('レビュー '+url,ref+' のレビュー待ち'));
   assert.equal((await call(seal)).code,0);
   const repo=n===14?'tools':'app';
   assert.deepEqual(adds(path).map(w=>w.url),['https://github.com/acme/'+repo+'/pull/'+n]);
  });
 }
 test('owners '+owners.length+' 件で未解決の PR #99 は以前の登録だけでは通さない',async t=>{
  const {call,write,path}=start(t);
  write('waits/config.json',JSON.stringify({owners,repoAliases:{app:'acme/app'}}));
  write(report,done+'3\t2026-01-03T10:00:00Z\t3\tneed-external\tp\tPR #99 のレビュー待ち\n');
  const args=['add','--task','task-a','--kind','manual','--what','確認','--then','連絡'];
  assert.equal((await call(args,{now:()=>Date.parse('2026-01-02T12:00Z')})).code,0);
  assert.equal((await call(seal)).code,1);
  assert.equal((await call(args)).code,0);
  assert.equal((await call(seal)).code,1,'報告後でも PR 以外の登録では通さない');
  assert.equal(adds(path).length,2);
  assert.equal((await call(none)).code,0);
  assert.equal((await call(seal)).code,0);
  assert.equal(adds(path).length,2);
 });
}
test('未知の名前や ask/1 をリポジトリと推測せず、報告後の PR の登録で通す',async t=>{
 const {call,write,path}=start(t);
 write(report,request.replace(url,'unknown#13、ask/1 #2'));
 assert.equal((await call(seal)).code,1);
 assert.equal((await call(['add','--task','task-a','--kind','pr','--url',url,'--expect','review','--what','確認','--then','連絡'])).code,0);
 assert.equal((await call(seal)).code,0);
 assert.equal(adds(path).length,1);
});
test('読めない保存先を知らせ、日時の達成と別の未登録の担当も表示する',async t=>{
 const {call,write,path}=start(t);
 for(const name of ['task-b','task-c'])mkdirSync(path('archive/tasks/'+name),{recursive:true});
 write('archive/tasks/task-b/report.log',done);
 symlinkSync(path('archive/tasks/task-b/report.log'),path('archive/tasks/task-c/report.log'));
 const add=await call(['add','--kind','datetime','--due','2026-01-01 10:00','--what','開始','--then','確認']);
 assert.equal(add.code,0);
 for(const op of ['check','due']){
  const out=await call([op]);
  assert.equal(out.code,0);
  assert.ok(out.stdout.includes('wait-met\t'+add.stdout.trim()+'\t'));
  assert.match(out.stdout,/^wait-unregistered\ttask-b\t/m);
  assert.match(out.stdout,/^check-error\twaits-archive\t読めない保存先 1 件: task-c$/m);
 }
});
function adds(path){
 return readFileSync(path('waits/log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).filter(e=>e.op==='add');
}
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
 write(report,request.replace(url,'ask/1、依頼 3')+done.replace('2\tdone','1\tnote'));
 assert.equal((await call(seal)).code,0);
 assert.equal(JSON.parse(readFileSync(path('waits/log.jsonl'),'utf8').split('\n')[0]).url,url);
});
test('1/2 のレビュー後に再依頼すると、1/3 の待ちだけを一度追加する',async t=>{
 const {call,write,path,tick}=start(t);
 tick(-3*86400000);
 write(report,request);
 assert.equal((await call(seal)).code,0);
 tick(3*86400000);
 mkdirSync(path('state/waits'),{recursive:true});
 const review=Date.parse('2026-01-02T10:00Z'),okAt=Date.parse('2026-01-04T12:00Z');
 write('state/waits/facts.json',JSON.stringify({started:okAt,prs:{[url]:{state:'OPEN',review,okAt}}}));
 assert.match((await call(['list'])).stdout,/休止 レビュー/);
 write(report,request+'2\t2026-01-03T10:00:00Z\t2\tneed-external\tp\t再レビュー '+url+'\n');
 assert.equal((await call(seal)).code,0);
 assert.equal((await call(seal)).code,0);
 assert.deepEqual(adds(path).map(w=>w.since),['2026-01-01T10:00:00.000Z','2026-01-03T10:00:00.000Z']);
});
test('merged・released はレビューを代替せず、報告後に CLI で登録したレビューは重複しない',async t=>{
 const {call,write,path}=start(t);
 const add=['add','--kind','pr','--task','task-a','--what','確認','--then','連絡','--expect'];
 for(const expect of ['merged','released'])assert.equal((await call([...add,expect,'--url',url])).code,0);
 assert.equal((await call([...add,'review','--url',url+'3','--since','2026-01-01T09:59:00Z'])).code,0);
 write(report,request.trimEnd()+' '+url+'3\n');
 assert.equal((await call(seal)).code,0);
 assert.deepEqual(adds(path).filter(w=>w.origin==='auto').map(w=>w.url),[url]);
});
test('本文の短縮表記を PR 欄より優先し、解決できなければ登録しない',async t=>{
 const {call,write,path}=start(t);
 write('waits/config.json',JSON.stringify({repoAliases:{app:'acme/app'}}));
 write(report,request.replace(url,'unknown#13'));
 assert.equal((await call(seal)).code,1);
 write(report,request.replace(url,'app#13、app #14'));
 assert.equal((await call(seal)).code,0);
 assert.deepEqual(adds(path).map(w=>w.url),[url.replace('12','13'),url.replace('12','14')]);
});
test('初回報告と同時刻の CLI 登録も同じレビュー依頼として扱う',async t=>{
 const {call,write,path}=start(t);
 write(report,request);
 const args=['add','--kind','pr','--task','task-a','--url',url,'--expect','review',
  '--what','確認','--then','連絡','--since','2026-01-01T09:59:00Z'];
 assert.equal((await call(args,{now:()=>Date.parse('2026-01-01T10:00Z')})).code,0);
 assert.equal((await call(seal)).code,0);
 assert.equal(adds(path).length,1);
});
