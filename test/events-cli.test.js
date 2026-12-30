import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,rm,readdir,symlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setup,waitUntil} from './answer-helpers.js';
import {fakeHerdr} from './helpers.js';
import {eventDirectory} from '../src/watch/store.js';
import {openAsk,putAnswer,ackAnswer} from '../src/answer/operations.js';
const report=(seq=1,time='2026-11-30T00:00:00Z',state='need-user')=>`${seq}\t${time}\t2\t${state}\tw1AV:p1\t本文は秘密\n`;
async function fixture(t,{empty=false}={}) {
 const f=await setup(t);await writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | w1AV |\n');
 await writeFile(join(f.dir,'../state.md'),'- 段階: 主担当起動済み\n- workspace: w1AV\n- 主担当: 名前 DEMO-101 / pane w1AV:p1\n');await writeFile(join(f.dir,'../brief.md'),'');await writeFile(join(f.dir,'../report.log'),'');
 if(empty)await rm(join(f.dir,'1.md'));
 const calls=join(f.root,'calls');
 return {...f,calls,env:{...process.env,COS_BOARD_STATE_DIR:join(f.root,'state'),FAKE_HERDR_CALLS:calls}};
}
function start(t,f,args=[],extraEnv={}) {
 const child=spawn(process.execPath,['bin/cos-events.js','--cos-root',f.root,'--herdr',fakeHerdr,'--interval-ms','10','--settle-ms','10','--batch-cooldown-ms','30',...args],{env:{...f.env,...extraEnv}});
 let stdout='',stderr='',code=null;child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 const closed=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',value=>{code=value;resolve({code,stdout,stderr});});});
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await closed;});
 return {child,closed,get stdout(){return stdout;},get stderr(){return stderr;},get code(){return code;}};
}
const batch=out=>/^batch\t([a-f0-9]{8})$/m.exec(out)?.[1];
async function ready(f,p){await waitUntil(async()=>{if(p.code!==null)throw Error(p.stderr||'早く終了しました');return (await readFile(join(f.root,'watch.pid'),'utf8')).trim()===String(p.child.pid);});}
test('初回に全項目を出し、doneの後は新しい報告だけを出す',async t=>{
 const f=await fixture(t);const first=await start(t,f).closed;assert.equal(first.code,0,first.stderr);assert.match(first.stdout,/^ask\tDEMO-101\t1\t1\t/m);assert.ok(batch(first.stdout));
 const p=start(t,f,['--done',batch(first.stdout)]);await ready(f,p);await writeFile(join(f.dir,'../report.log'),report());const next=await p.closed;assert.equal(next.code,0,next.stderr);assert.match(next.stdout,/^report\t/);assert.doesNotMatch(next.stdout,/^ask\t/m);
 const directory=await eventDirectory(join(f.root,'state'),f.root);const saved=await Promise.all((await readdir(directory)).map(n=>readFile(join(directory,n),'utf8')));for(const text of saved)assert.doesNotMatch(text,/本文は秘密|選ぶ/);
});
test('doneを渡さなければ再通知し、停止中に作った問いも次回すぐ出す',async t=>{
 const f=await fixture(t);const first=await start(t,f).closed;assert.equal(first.code,0,first.stderr);const second=await start(t,f).closed;assert.equal(second.code,0,second.stderr);assert.match(second.stdout,/^ask\tDEMO-101/m);
 await writeFile(join(f.dir,'2.md'),'# 問い\n## 問い\n追加の問い\n');const third=await start(t,f,['--done',batch(second.stdout)]).closed;assert.equal(third.code,0,third.stderr);assert.match(third.stdout,/^ask\tDEMO-101\t2\t/m);
});
test('報告が短くなっても同番号別時刻・短い新しい末尾を検出する',async t=>{
 const f=await fixture(t,{empty:true});await writeFile(join(f.dir,'../report.log'),report(5));const first=await start(t,f).closed;assert.equal(first.code,0,first.stderr);
 await writeFile(join(f.dir,'../report.log'),report(5,'2026-11-30T00:01:00Z'));const second=await start(t,f,['--done',batch(first.stdout)]).closed;assert.equal(second.code,0,second.stderr);
 await writeFile(join(f.dir,'../report.log'),report(1,'2026-11-30T00:02:00Z','done'));const third=await start(t,f,['--done',batch(second.stdout)]).closed;assert.equal(third.code,0,third.stderr);assert.match(third.stdout,/report\tDEMO-101\t1\t2\tdone/);
});
test('batchをdoneした後に増えたneed-external2件とdoneをworkingで隠さず出す',{timeout:10000},async t=>{
 const f=await fixture(t,{empty:true}),path=join(f.dir,'../report.log');
 const initial=report(1);await writeFile(path,initial);
 const first=await start(t,f).closed;assert.equal(first.code,0,first.stderr);assert.ok(batch(first.stdout));
 await writeFile(path,initial+report(2,'2026-11-30T00:01:00Z','need-external')+report(3,'2026-11-30T00:02:00Z','need-external')+report(4,'2026-11-30T00:03:00Z','done')+report(5,'2026-11-30T00:04:00Z','working'));
 const next=await start(t,f,['--done',batch(first.stdout)]).closed;
 assert.equal(next.code,0,next.stderr);assert.ok(batch(next.stdout));
 assert.deepEqual(next.stdout.trimEnd().split('\n').filter(line=>line.startsWith('report\t')),[
  'report\tDEMO-101\t2\t2\tneed-external\t本文は秘密',
  'report\tDEMO-101\t3\t2\tneed-external\t本文は秘密',
  'report\tDEMO-101\t4\t2\tdone\t本文は秘密',
 ]);
});
test('answerはdone後に再通知し、ack後は通知しない',async t=>{
 const f=await fixture(t);await openAsk(f.args);await putAnswer({...f.args,actor:{role:'board',session:null},choice:1,now:new Date(Date.now()-46000)});
 const first=await start(t,f,['--answer-repeat-ms','60']).closed;assert.equal(first.code,0,first.stderr);assert.match(first.stdout,/^answer\tDEMO-101\t1\t/m);
 const second=await start(t,f,['--done',batch(first.stdout),'--answer-repeat-ms','60']).closed;assert.equal(second.code,0,second.stderr);assert.match(second.stdout,/^answer\t/m);
 await ackAnswer(f.args);const p=start(t,f,['--done',batch(second.stdout)]);await ready(f,p);await writeFile(join(f.dir,'../report.log'),report());const next=await p.closed;assert.equal(next.code,0,next.stderr);assert.doesNotMatch(next.stdout,/^answer\t/m);
});
test('watch.pidの交代は出力なしの3、待つものが無ければ継続する',async t=>{
 const f=await fixture(t,{empty:true}),p=start(t,f);await ready(f,p);await waitUntil(async()=>{const lines=(await readFile(f.calls,'utf8')).trim().split('\n');return lines.length>=4;});assert.equal(p.code,null);await writeFile(join(f.root,'watch.pid'),'999999\n');const r=await p.closed;assert.equal(r.code,3);assert.match(r.stdout,/別の見張り/);assert.equal(batch(r.stdout),undefined);
});
test('台帳なしは2、起動時の一覧失敗は1、未知の引数は2',async t=>{
 const f=await fixture(t);for(const args of [['--unknown'],['--state-dir','/tmp/no']])assert.equal((await start(t,f,args).closed).code,2);
 assert.equal((await start(t,f,['--startup-retries','1'],{FAKE_HERDR_FAIL:'all'}).closed).code,1);await rm(join(f.root,'ledger.md'));const r=await start(t,f).closed;assert.equal(r.code,2);assert.match(r.stderr,/台帳がありません/);
});
test('起動後の一覧取得失敗中も未確認項目を出す',async t=>{
 const f=await fixture(t,{empty:true}),herdr=join(f.root,'herdr');await writeFile(herdr,'#!/bin/bash\nif [ -f "$FAIL_FILE" ]; then exit 1; fi\nexec "'+process.execPath+'" "'+fakeHerdr+'" "$@"\n');const {chmod}=await import('node:fs/promises');await chmod(herdr,0o700);const failure=join(f.root,'fail');
 const p=start(t,f,['--herdr',herdr,'--max-failures','100'],{FAIL_FILE:failure});await ready(f,p);await waitUntil(async()=>{return (await readFile(f.calls,'utf8')).trim().split('\n').length>=4;});await writeFile(failure,'');await writeFile(join(f.dir,'../report.log'),report());const r=await p.closed;assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/^report\t/m);assert.ok(batch(r.stdout));
});
test('入口はsymlink経由でもリポジトリへ移る',async t=>{
 const f=await fixture(t);const link=join(f.root,'events');await symlink(resolve('bin/cos-events'),link);const child=spawn(link,['--cos-root',f.root,'--herdr',fakeHerdr,'--settle-ms','1'],{cwd:f.root,env:f.env});let out='';child.stdout.on('data',b=>out+=b);child.stderr.resume();const [code]=await once(child,'close');assert.equal(code,0);assert.ok(batch(out));
});

test('無いdoneの警告は、何も出すものがなく待機中でもstderrに出す',async t=>{
 const f=await fixture(t,{empty:true}),p=start(t,f,['--done','ffffffff']);await ready(f,p);await waitUntil(()=>p.stderr.includes('控え ffffffff がありません'));assert.equal(p.code,null);
});
test('起動時の一覧が一回失敗しても実CLIは読み直して0で項目を出す',async t=>{
 const f=await fixture(t),path=join(f.root,'retry-herdr.mjs'),{chmod}=await import('node:fs/promises');await writeFile(path,`#!${process.execPath}\nimport {existsSync,writeFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';\nconst mark=new URL('./retried',import.meta.url);if(process.argv[2]==='workspace'&&!existsSync(mark)){writeFileSync(mark,'');process.exit(1);}process.stdout.write(execFileSync(${JSON.stringify(process.execPath)},[${JSON.stringify(fakeHerdr)},...process.argv.slice(2)]));\n`);await chmod(path,0o700);const r=await start(t,f,['--herdr',path,'--startup-retries','1']).closed;assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/^ask\tDEMO-101\t/m);
});

import {parseEventOptions} from '../src/watch/options.js';
test('急ぎは既定3秒、正の整数で指定',()=>{
 assert.equal(parseEventOptions([]).urgentSettleMs,3000);
 assert.equal(parseEventOptions(['--urgent-settle-ms','500']).urgentSettleMs,500);
 assert.throws(()=>parseEventOptions(['--urgent-settle-ms','0']),/正の整数/);
});
