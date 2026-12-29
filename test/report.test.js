import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,utimes,rename,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeReport,showReports} from '../src/report/report.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {question} from './answer-helpers.js';
import {parseReportTime} from '../src/parse/date.js';

async function setup(t){
 const home=await mkdtemp(join(tmpdir(),'report-')),previous=process.env.HOME;process.env.HOME=home;
 t.after(async()=>{process.env.HOME=previous;await rm(home,{recursive:true,force:true});});
 const dir=join(home,'develop','.cos','tasks','DEMO-101');await mkdir(join(dir,'ask'),{recursive:true});await writeFile(join(dir,'lead'),'lead-session\n');
 const write=(state,text,extra={})=>writeReport({id:'DEMO-101',request:'1',state,text,...extra},{session:'lead-session',pane:'w1:p1',now:new Date('2026-12-01T00:00:00Z')});
 return {dir,write};
}
test('need-user must start with an existing nonempty ask; other states ignore ask references',async t=>{
 const {dir,write}=await setup(t);
 for(const text of ['質問です','前置き ask/1.md','ask/0.md','ask/1.md 質問']){const r=await write('need-user',text);assert.equal(r.code,2);}
 await writeFile(join(dir,'ask/1.md'),'');assert.equal((await write('need-user','ask/1.md')).code,2);
 await writeFile(join(dir,'ask/1.md'),'質問');assert.equal((await write('need-user','ask/1.mdとask/2.md')).code,2);
 await assert.rejects(readFile(join(dir,'report.log')), {code:'ENOENT'});
 for(const state of ['working','note','need-external','done'])assert.equal((await write(state,'ask/11 の答えを受領')).code,0);
 assert.equal((await readFile(join(dir,'report.log'),'utf8')).trim().split('\n').length,4);
});
test('unpublished asks and old request warn after recording; untrusted state is silent',async t=>{
 const {dir,write}=await setup(t);await writeFile(join(dir,'ask/1.md'),'質問');
 let r=await write('need-user','ask/1.md 質問');assert.equal(r.code,0);assert.match(r.stderr,/cos-answer open/);
 await writeFile(join(dir,'state.md'),'- workspace: w1AV\n- 主担当: 名前 DEMO-101 / pane w1AV:p1 / セッションは lead\n## 依頼\n| 番号 | 送達 |\n| --- | --- |\n| 2 | 送信中 |\n');
 r=await write('working','進行');assert.equal(r.code,0);assert.match(r.stderr,/今の依頼.*2/);
 await writeFile(join(dir,'state.md'),'壊れた状態');r=await write('working','進行');assert.equal(r.stderr,'');
});
test('sanitize controls, count codepoints, serialize parseable local timestamp and show latest status/note',async t=>{
 const {dir,write}=await setup(t);assert.equal((await write('working','😀'.repeat(500))).code,0);assert.equal((await write('working','😀'.repeat(501))).code,2);
 assert.equal((await write('note',' \tメモ\n本文\x7f ')).code,0);
 const lines=(await readFile(join(dir,'report.log'),'utf8')).trimEnd().split('\n');assert.equal(lines[1].split('\t')[5],'メモ 本文');
 assert.match(lines[0].split('\t')[1],/^2026-12-01T\d\d:\d\d:\d\d[+-]\d{4}$/);assert.ok(parseReportTime(lines[0].split('\t')[1]));
 const r=await showReports('DEMO-101');assert.equal(r.code,0);assert.match(r.stdout,/報告 2 件/);assert.match(r.stdout,/状態: 1\t/);assert.match(r.stdout,/メモ: 2\t/);
});
test('invalid inputs do not touch storage',async t=>{
 const {write}=await setup(t);
 for(const extra of [{id:'../bad'},{request:'0'},{request:'10000'},{state:'bad'},{text:'\n\t'}])assert.equal((await write('working','本文',extra)).code,2);
});
test('reject report/ask/directory symlinks and missing lead; wrong session is 4',async t=>{
 const {dir,write}=await setup(t);
 assert.equal((await writeReport({id:'DEMO-101',request:'1',state:'note',text:'メモ'},{session:'other'})).code,4);
 await symlink(join(dir,'lead'),join(dir,'report.log'));assert.equal((await write('working','本文')).code,3);
 await symlink(join(dir,'lead'),join(dir,'ask/1.md'));assert.equal((await write('need-user','ask/1.md')).code,2);
 await rm(join(dir,'lead'));assert.equal((await write('working','本文')).code,3);
});
test('stale lock is removed; fresh lock times out with code 3',async t=>{
 const {dir,write}=await setup(t),lock=join(dir,'.report.lock');await writeFile(lock,'stale');await utimes(lock,new Date(0),new Date(0));
 assert.equal((await write('working','本文')).code,0);await writeFile(lock,'held');const r=await write('working','本文');assert.equal(r.code,3);assert.match(r.stderr,/lock|ロック/);
});

test('published question has no warning and task directory symlink is refused',async t=>{
 const {dir,write}=await setup(t);await writeFile(join(dir,'ask/1.md'),question);
 const opened=await openAsk({cosRoot:join(dir,'../..'),id:'DEMO-101',ask:1,actor:{role:'lead',session:'lead-session'},now:new Date('2026-12-01T00:00:00Z')});assert.equal(opened.code,'ok');
 assert.equal((await write('need-user','ask/1.md 質問')).stderr,'');
 await symlink(dir,join(dir,'../DEMO-102'));const r=await write('note','本文',{id:'DEMO-102'});assert.equal(r.code,3);
});

test('show all ignores plain files in tasks',async t=>{const {dir}=await setup(t);await writeFile(join(dir,'../README.md'),'説明');const result=await showReports();assert.equal(result.stdout,'== DEMO-101（報告なし）\n');});

test('fix1-1: askUsable matches report acceptance for nonempty files',async t=>{
 const {askUsable}=await import('../src/parse/ask.js');assert.equal(typeof askUsable,'function');
 const {dir,write}=await setup(t);
 for(const text of ['見出しなし',' ']){await writeFile(join(dir,'ask/1.md'),text);assert.equal(askUsable({kind:'text',text}),true);assert.equal((await write('need-user','ask/1.md 確認')).code,0);}
 for(const source of [{kind:'text',text:''},{kind:'missing'},{kind:'error',reason:'読めない'}])assert.equal(askUsable(source),false);
});

test('fix1-4: stale reclaim guard left by a killed writer is recovered and future reports succeed',async t=>{
 const {dir,write}=await setup(t),lock=join(dir,'.report.lock');
 for(const path of [lock,lock+'.reclaim']){await writeFile(path,'killed writer');await utimes(path,new Date(0),new Date(0));}
 for(let i=0;i<2;i++){const r=await write('working','再開');assert.equal(r.code,0,r.stderr);}
 assert.deepEqual((await readFile(join(dir,'report.log'),'utf8')).trim().split('\n').map(row=>row.split('\t')[0]),['1','2']);
 for(const path of [lock,lock+'.reclaim'])await assert.rejects(readFile(path),{code:'ENOENT'});
});

test('fix1-7: trim ASCII spaces only and preserve Japanese and nonbreaking spaces',async t=>{
 const {dir,write}=await setup(t);for(const text of ['　本文　','\u00a0本文\u00a0','　'])assert.equal((await write('note',' '+text+' ')).code,0);
 const rows=(await readFile(join(dir,'report.log'),'utf8')).split('\n').slice(0,-1);assert.deepEqual(rows.map(row=>row.split('\t')[5]),['　本文　','\u00a0本文\u00a0','　']);
});
test('fix1-7: lead authorization precedes need-user format checks',async t=>{
 await setup(t);const r=await writeReport({id:'DEMO-101',request:'1',state:'need-user',text:'質問だけ'},{session:'other'});assert.equal(r.code,4);
});
test('fix1-7: untrusted request table does not warn about request mismatch',async t=>{
 const {dir,write}=await setup(t);await writeFile(join(dir,'state.md'),'- workspace: w1AV\n- 主担当: 名前 DEMO-101 / pane w1AV:p1 / セッションは lead\n## 依頼\n| 番号 | 送達 |\n| --- | --- |\n| 2 | 送信済み |\n| 3 | 不明 |\n');const r=await write('working','進行');assert.equal(r.code,0);assert.equal(r.stderr,'');
});
test('fix1-7: show lists affected IDs when tasks is symlinked instead of saying empty',async t=>{
 const {dir}=await setup(t),tasks=join(dir,'..'),outside=join(dir,'../../outside-tasks');await rename(tasks,outside);await symlink(outside,tasks);
 const r=await showReports();assert.equal(r.code,0);assert.equal(r.stdout,'== DEMO-101: 保存先が無いか、通常のディレクトリではありません\n');assert.doesNotMatch(r.stdout,/進行中のタスクはありません/);
});

test('fix1-7: unreadable tasks is reported as a destination failure, not an empty ledger',async t=>{
 const {dir}=await setup(t),tasks=join(dir,'..');await chmod(tasks,0);
 try{const r=await showReports();assert.match(r.stdout,/保存先が無いか、通常のディレクトリではありません/);assert.doesNotMatch(r.stdout,/進行中のタスクはありません/);}finally{await chmod(tasks,0o700);}
});

test('fix1-7: show retains discoverable IDs when tasks has no traversal permission',async t=>{
 const {dir}=await setup(t),tasks=join(dir,'..');await chmod(tasks,0o400);
 try{const r=await showReports();assert.equal(r.stdout,'== DEMO-101: 保存先が無いか、通常のディレクトリではありません\n');}finally{await chmod(tasks,0o700);}
});

for(const replacement of ['observed guard','owned guard','main lock'])test('fix1-4: reclaim preserves a fresh replacement of '+replacement,async t=>{
 const {dir,write}=await setup(t),lock=join(dir,'.report.lock'),guard=lock+'.reclaim';await writeFile(lock,'old main');await utimes(lock,new Date(0),new Date(0));
 if(replacement==='observed guard'){await writeFile(guard,'old guard');await utimes(guard,new Date(0),new Date(0));}
 const realStat=fs.lstat;let replaced=false;
 t.mock.method(fs,'lstat',async(path,...args)=>{
  const info=await realStat(path,...args);
  if(!replaced&&path===(replacement==='observed guard'?guard:lock)){
   replaced=true;const target=replacement==='main lock'?lock:guard;await rm(target);await writeFile(target,'fresh replacement');
  }
  return info;
 });syncBuiltinESMExports();
 try{const r=await write('working','競合');assert.equal(r.code,3,r.stderr);assert.equal(await readFile(replacement==='main lock'?lock:guard,'utf8'),'fresh replacement');await assert.rejects(readFile(join(dir,'report.log')),{code:'ENOENT'});}
 finally{t.mock.restoreAll();syncBuiltinESMExports();}
});

test('証拠の無い人待ちは記録して直し方を警告する',async t=>{
 const {dir,write}=await setup(t),text='山田さんの返事待ち';
 const result=await write('need-external',text);
 assert.equal(result.code,0);
 assert.match(await readFile(join(dir,'report.log'),'utf8'),/need-external.*山田さんの返事待ち/);
 assert.match(result.stderr,/permalink.*need-user.*ask\/.*人待ちなし/);
});

test('permalink、対象外の明示、ほかの状態、常駐では人待ちを警告しない',async t=>{
 const {dir,write}=await setup(t),text='山田さんの返事待ち';
 for(const suffix of [' https://example.slack.com/archives/C123/p1796083200000000',' 人待ちなし'])assert.equal((await write('need-external',text+suffix)).stderr,'');
 for(const state of ['working','note','done'])assert.equal((await write(state,text)).stderr,'');
 await writeFile(join(dir,'state.md'),'- 常駐: はい\n');
 assert.equal((await write('need-external',text)).stderr,'');
});

test('報告で参照した ask に「まだ待つ」の答えがあれば警告しない',async t=>{
 const {dir,write}=await setup(t),text='山田さんの返事待ち ask/1.md';
 const args={cosRoot:join(dir,'../..'),id:'DEMO-101',ask:1,actor:{role:'lead',session:'lead-session'},now:new Date('2026-11-30T00:00:00Z')};
 await writeFile(join(dir,'ask/1.md'),question.replace('はい','まだ待つ'));
 assert.equal((await openAsk(args)).code,'ok');
 assert.match((await write('need-external',text)).stderr,/permalink/);
 assert.equal((await putAnswer({...args,choice:1})).code,'ok');
 assert.equal((await write('need-external',text)).stderr,'');
 assert.match((await write('need-external','Aさん待ち task/1')).stderr,/permalink/);
});

test('参照した ask の一覧を読めないときは警告しない',async t=>{
 const {dir,write}=await setup(t);
 await rename(join(dir,'ask'),join(dir,'backup'));
 await symlink(join(dir,'backup'),join(dir,'ask'));
 const result=await write('need-external','Aさん待ち ask/1.md');
 assert.equal(result.code,0);
 assert.equal(result.stderr,'');
 assert.match((await write('need-external','Aさん待ち')).stderr,/permalink/);
});

test('使えない印は人待ちと並べて警告し報告を残す',async t=>{
 const {dir,write}=await setup(t),text='Aさんの返事待ち。予約 次に見る: 12:00';
 const r=await write('need-external',text);
 assert.equal(r.code,0);
 assert.ok((await readFile(join(dir,'report.log'),'utf8')).endsWith(text+'\n'));
 assert.match(r.stderr,/permalink/);
 assert.match(r.stderr,/警告: 本文の「次に見る」を使えません（形が違います）。.*従来の条件.*YYYY-MM-DD HH:MM.*24 時間以内/);
 assert.doesNotMatch(r.stderr,/知らせ:/);
});

test('予約を示す語があり印がないときだけ書き方を知らせる',async t=>{
 const {write}=await setup(t);
 for(const text of ['予約','待ち受け','見張り','閉じないで','閉じると','このセッションで']){
  const r=await write('need-external',text);
  assert.equal(r.code,0);
  assert.match(r.stderr,/^知らせ: .*次に見る: YYYY-MM-DD HH:MM.*24 時間以内.*15 分後まで.*wait-idle.*予約が無ければ書かないでください$/);
 }
 assert.equal((await write('need-external','予約 次に見る: 2026-12-01 01:00')).stderr,'');
 assert.equal((await write('note','予約 次に見る: 未定')).stderr,'');
});

test('常駐には印の警告も知らせも出さない',async t=>{
 const {dir,write}=await setup(t);
 await writeFile(join(dir,'state.md'),'- 常駐: はい\n');
 for(const text of ['予約','次に見る: 未定'])assert.equal((await write('need-external',text)).stderr,'');
});

test('予約の知らせと中継の記録を両立し報告を残す',async t=>{
 const {dir,write}=await setup(t),text='予約あり。CoS へ確認をお願いします';
 const r=await write('need-external',text);
 assert.equal(r.code,0);
 assert.ok((await readFile(join(dir,'report.log'),'utf8')).endsWith(text+'\n'));
 const relay=JSON.parse(await readFile(join(dir,'../../relay/DEMO-101.1.json'),'utf8'));
 assert.equal(relay.seq,1);
 assert.match(r.stderr,/DEMO-101\/relay\/1/);
 assert.match(r.stderr,/知らせ: .*次に見る: YYYY-MM-DD HH:MM/);
});
