import test from 'node:test';
import assert from 'node:assert/strict';

import {mkdtempSync,mkdirSync,writeFileSync,existsSync,appendFileSync,rmSync,symlinkSync} from 'node:fs';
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

const manual=['add','--kind','manual','--what','a\tb','--then','c','--look','2026-01-01 10:00'];
test('担当のファイルを読めなくても日時の達成を通知し、更新を続ける',async t=>{
 const {call,path}=setup(t);
 mkdirSync(path('tasks/task-a'),{recursive:true});
 symlinkSync(path('ledger.md'),path('tasks/task-a/brief.md'));
 const id=(await call(['add','--kind','datetime','--due','2026-01-01 10:00','--what','開始','--then','確認'])).stdout.trim();
 for(const op of ['check','due']){
  const out=await call([op]);
  assert.equal(out.code,0);
  assert.ok(out.stdout.includes('wait-met\t'+id+'\t'));
  assert.match(out.stdout,/^check-error\twaits-task\t読めない担当 1 件: task-a$/m);
 }
 symlinkSync(path('ledger.md'),path('tasks/task-a/report.log'));
 assert.equal((await call(['refresh'])).code,0);
 assert.equal((await call(['seal','task-a'])).code,2);
});
test('読み取り失敗は 2、due と list は書かず、check だけが表示を記録',async t=>{
 const {call,path}=setup(t);
 assert.equal((await call(['check'])).code,2);
 const id=(await call(manual)).stdout.trim();
 assert.match(id,/^w-[0-9a-f]{8}$/);
 assert.match((await call(['list'])).stdout,/manual/);
 const due=await call(['due']);
 assert.match(due.stdout,/^wait-stale\tw-\w+\t[^\t\n]+a b.*\n$/);
 assert.ok(!existsSync(path('state')));
 assert.deepEqual(await call(['check']),due);
 assert.ok(existsSync(path('state/waits/shown.json')));
 assert.equal((await call(['assign',id,'missing'])).code,2);
 assert.equal((await call(['assign',id,'task-a'])).code,0);
 assert.equal((await call(['due'])).stdout,'');
 assert.match((await call(['list','--task','task-a'])).stdout,/休止/);
 assert.equal((await call(['close',id,'--reason','met'])).code,0);
 assert.equal((await call(['list'])).stdout,'');
 assert.match((await call(['list','--all'])).stdout,/終了/);
 assert.equal((await call(['snooze',id,'--until','2026-01-05 12:00'])).code,2);
});
test('先送りの上限は新しい追記だけに適用する',async t=>{
 const {call,write}=setup(t);
 const id=(await call(manual)).stdout.trim();
 const snooze=until=>call(['snooze',id,'--until',until]);
 assert.equal((await snooze('2026-01-18T12:00:01Z')).code,2);
 assert.equal((await snooze('2026-01-18T12:00:00Z')).code,0);
 write('waits/config.json',JSON.stringify({v:1,limits:{snoozeMaxMs:7*86400000}}));
 assert.equal((await call(['check'])).stdout,'');
 assert.equal((await snooze('2026-01-11T12:00:01Z')).code,2);
 assert.equal((await snooze('2026-01-11T12:00:00Z')).code,0);
});
test('先送り、壊れた行の後に新規を出さず追記もしない',async t=>{
 const {call,path}=setup(t);
 const id=(await call(manual)).stdout.trim();
 assert.equal((await call(['snooze',id,'--until','2026-01-05 12:00'])).code,0);
 assert.equal((await call(['due'])).stdout,'');
 await call(manual);
 appendFileSync(path('waits/log.jsonl'),'?\n');
 assert.equal((await call(['check'])).stdout,'check-error\twaits-log\tL4\n');
 assert.equal((await call(manual)).code,2);
});
test('Slack が 3 時間読めなければまとめて 1 行、無効時は日数だけ',async t=>{
 const {call,write,tick}=setup(t);
 for(let i=0;i<6;i++)await call(['add','--kind','slack-reply','--url','https://example.slack.com/archives/C1/p1700000000000100','--what','a','--then','b']);
 assert.doesNotMatch((await call(['due'])).stdout,/不明/);
 write('waits/config.json',JSON.stringify({v:1,slack:{enabled:true,keychainService:'test',selfUserId:'U1'}}));
 assert.doesNotMatch((await call(['check'])).stdout,/waits-unknown/);
 tick(10800000);
 const out=(await call(['check'])).stdout;
 assert.match(out,/wait-stale.*不明/);
 assert.match(out,/check-error\twaits-unknown\t.*Slack 6/);
 assert.equal(out.match(/waits-unknown/g).length,1);
});

test('ダミーの台帳と控えから 3 種を各 1 行、URL 後の空白とタブを確認',async t=>{
 const {call,path,write}=setup(t);
 write('ledger.md',header);
 write('waits/config.json',JSON.stringify({owners:['acme'],slack:{enabled:true,keychainService:'test',selfUserId:'U1'}}));
 const url='https://github.com/acme/app/pull/12';
 const slack='https://example.slack.com/archives/C1/p1700000000000100';
 const add=['add','--what','a','--then','b','--since','2026-01-01T12:00:00Z'];
 await call([...add,'--kind','slack-reply','--url',slack]);
 await call([...add,'--kind','pr','--url',url,'--expect','review']);
 const started=Date.parse('2026-01-04T12:00Z');
 const pr={okAt:started,mine:true,state:'OPEN',requests:0,activity:started-72*3600000,title:'a\tb\nc'};
 mkdirSync(path('state/waits'),{recursive:true});
 write('state/waits/facts.json',JSON.stringify({started,prs:{[url]:pr,[url+'3']:pr},
   threads:{'C1:1700000000.000100':{okAt:started,messages:[]}}}));
 const lines=(await call(['check'])).stdout.trimEnd().split('\n');
 assert.deepEqual(lines.map(l=>l.split('\t')[0]),['pr-no-reviewer','wait-stale','pr-idle']);
 assert.ok(lines.every(l=>l.split('\t').length===3));
 assert.ok(lines[0].endsWith(url+' '));
 assert.match(lines[2],/a b c/);
 assert.equal((await call(['snooze','acme/app#123','--until','2026-01-05 12:00'])).code,0);
 assert.doesNotMatch((await call(['check'])).stdout,/pr-idle/);
});
test('表示した行だけ残し、不正な close 後は新規を黙らせる',async t=>{
 const {path,call}=setup(t);
 const id=(await call(manual)).stdout.trim();
 await call(['check']);
 await call(manual);
 appendFileSync(path('waits/log.jsonl'),'{"op":"close"}\n');
 const out=(await call(['check'])).stdout;
 assert.equal(out.match(/wait-stale/g).length,1);
 assert.ok(out.includes(id));
 assert.match(out,/waits-log\tL3/);
});
