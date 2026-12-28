import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {writeFile,readFile,rename,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setup,waitUntil} from './answer-helpers.js';
import * as ops from '../src/answer/operations.js';
import {waitForAnswers} from '../src/answer/wait.js';
const run=(root,args,session='lead-session')=>new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,['bin/cos-answer.js','--cos-root',root,...args],{env:{...process.env,CLAUDE_CODE_SESSION_ID:session}});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));
});
test('CLI は権限・引数・各状態を検査し、答えの本文は ack だけに出す',async t=>{
 const {root,args}=await setup(t);
 assert.equal((await run(root,['open','DEMO-101','1'],'other')).code,4);
 assert.equal((await run(root,['open','DEMO-101','01'])).code,2);
 assert.equal((await run(root,['open','DEMO-101','1'])).code,0);
 assert.equal((await run(root,['open','DEMO-101','1'])).code,3);
 assert.equal((await run(root,['put','DEMO-101','1','--choice','9'])).code,2);
 const put=await run(root,['put','DEMO-101','1','--note','秘密の本文'],'cos-session');assert.equal(put.code,0);assert.match(put.stdout,/answer\tDEMO-101\t1\t/);assert.match(put.stdout,/waiter\tnone/);assert.ok(!put.stdout.includes('秘密'));
 assert.equal((await run(root,['put','DEMO-101','1','--choice','1'])).code,3);
 const pending=await run(root,['pending','--all'],'other');assert.equal(pending.code,0);assert.match(pending.stdout,/ack\tDEMO-101/);assert.ok(!pending.stdout.includes('秘密'));assert.match(pending.stdout,/ask\/1.md の答えを受領/);
 assert.equal((await run(root,['cleanup','DEMO-101'],'cos-session')).code,2);
 const ack=await run(root,['ack','DEMO-101','1']);assert.equal(ack.code,0);assert.ok(ack.stdout.includes('秘密の本文'));assert.match(ack.stdout,/ask\/1.md の答えを受領/);
 const again=await run(root,['ack','DEMO-101','1']);assert.equal(again.code,3);assert.match(again.stdout,/applied\tno/);
 assert.match((await run(root,['pending','DEMO-101'])).stdout,/resume\t/);
 assert.equal((await run(root,['abandon','DEMO-101','1','中止'])).code,0);
 assert.equal((await run(root,['applied','DEMO-101','1'])).code,3);
 assert.equal((await run(root,['cleanup','DEMO-101'],'cos-session')).code,0);
 assert.equal((await run(root,['wait','DEMO-101','--owner-pid','bad'])).code,2);
 const failed=await run(root,['wait','DEMO-101','--owner-pid','99999999']);assert.equal(failed.code,6);assert.ok(failed.stderr);
});
const heartbeat=async dir=>JSON.parse(await readFile(join(dir,'wait.json'),'utf8'));
const dependencies={processInfo:async()=>({start:'開始',parent:1,command:'shell'}),alive:()=>true};
test('wait は既存の CoS の答えを何度でも通知し、記録を消費しない',async t=>{
 const {root,dir,args}=await setup(t);await ops.openAsk(args);await ops.putAnswer({...args,actor:{role:'cos',session:'cos-session'},note:'秘密の本文'});
 for(let i=0;i<2;i++){const result=await waitForAnswers({...args,ownerPid:123,intervalMs:10},dependencies);assert.equal(result.code,0);assert.match(result.stdout,/answer\tDEMO-101/);assert.match(result.stdout,/ask\/1.md の答えを受領/);assert.ok(!result.stdout.includes('秘密'));assert.ok(!(await readdir(dir)).includes('wait.json'));}
 assert.ok(!(await readdir(dir)).includes('1.ack.json'));await ops.ackAnswer(args);
 const result=await waitForAnswers({...args,ownerPid:123,intervalMs:10},{...dependencies,alive:()=>false});assert.equal(result.code,6);
});
test('wait は親への代替なし・持ち主消失・タスク差し替え・signalを検出する',async t=>{
 const {root,dir,args}=await setup(t);let inspected=0;
 assert.equal((await waitForAnswers(args,{...dependencies,processInfo:async()=>{inspected++;return {start:'s',parent:42,command:'shell'};}})).code,6);assert.equal(inspected,6);
 for(const effect of ['owner','task','signal']){
  const controller=new AbortController();let alive=true;
  const promise=waitForAnswers({...args,ownerPid:123,intervalMs:10,signal:controller.signal},{...dependencies,alive:()=>alive});
  await waitUntil(()=>heartbeat(dir));
  if(effect==='owner')alive=false;
  if(effect==='task')await rename(join(root,'tasks','DEMO-101'),join(root,'tasks','OLD'));
  if(effect==='signal')controller.abort();
  const result=await promise;assert.equal(result.code,effect==='signal'?7:6);
  if(effect==='task')await rename(join(root,'tasks','OLD'),join(root,'tasks','DEMO-101'));
 }
});
test('新しい待ち受けが古いものを終了させ、heartbeatは2秒ごとに更新する',async t=>{
 const {dir,args}=await setup(t);const firstController=new AbortController(),secondController=new AbortController();
 t.after(()=>{firstController.abort();secondController.abort();});
 const first=waitForAnswers({...args,now:undefined,ownerPid:123,intervalMs:20,signal:firstController.signal},dependencies);
 const initial=await waitUntil(()=>heartbeat(dir));
 const second=waitForAnswers({...args,now:undefined,ownerPid:123,intervalMs:20,signal:secondController.signal},dependencies);
 assert.equal((await first).code,3);const before=await waitUntil(async()=>{const value=await heartbeat(dir);return value.owner!==initial.owner&&value;});assert.notEqual(before.owner,initial.owner);
 const after=await waitUntil(async()=>{const value=await heartbeat(dir);return value.at>before.at&&value;});assert.ok(after.at>before.at);assert.equal(after.owner,before.owner);secondController.abort();assert.equal((await second).code,7);
});
test('wait は pane・lead の答えと受領済みを通知しない',async t=>{
 const {args}=await setup(t);await ops.openAsk(args);await ops.putAnswer({...args,choice:1});
 let loops=0;const result=await waitForAnswers({...args,ownerPid:123,intervalMs:10},{...dependencies,alive:()=>++loops<4});assert.equal(result.code,6);assert.equal(result.stdout,'');
});

test('実際の持ち主プロセスを止めるとwaitが終了する',async t=>{
 const {dir,args}=await setup(t);const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)']);const closed=new Promise(r=>child.once('close',r));t.after(async()=>{child.kill();await closed;});
 const waiting=waitForAnswers({...args,ownerPid:child.pid,intervalMs:10},{processInfo:dependencies.processInfo});await waitUntil(()=>heartbeat(dir));child.kill();await closed;
 assert.equal((await waiting).code,6);assert.ok(!(await readdir(dir)).includes('wait.json'));
});
test('タスクの名前を変えても自分のheartbeatを残さない',async t=>{
 const {root,dir,args}=await setup(t);const controller=new AbortController();t.after(()=>controller.abort());
 const promise=waitForAnswers({...args,ownerPid:123,intervalMs:10,signal:controller.signal},dependencies);await waitUntil(()=>heartbeat(dir));
 const moved=join(root,'tasks','MOVED');await rename(join(root,'tasks','DEMO-101'),moved);assert.equal((await promise).code,6);assert.ok(!(await readdir(join(moved,'ask'))).includes('wait.json'));
});

test('開始時刻が同じ待ち受けも一方だけが残る',async t=>{
 const {args,dir}=await setup(t);const time=Date.now(),RealDate=Date;
 globalThis.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};t.after(()=>{globalThis.Date=RealDate;});
 const a=new AbortController(),b=new AbortController();t.after(()=>{a.abort();b.abort();});
 const first=waitForAnswers({...args,ownerPid:123,intervalMs:10,signal:a.signal},dependencies);
 await waitUntil(()=>heartbeat(dir));const second=waitForAnswers({...args,ownerPid:123,intervalMs:10,signal:b.signal},dependencies);
 let completed;void first.then(value=>{completed=value;});void second.then(value=>{completed=value;});const winner=await waitUntil(()=>completed);a.abort();b.abort();await Promise.all([first,second]);assert.equal(winner.code,3);
});

test('入口はシンボリックリンク経由でもリポジトリへ移動して実行する',async t=>{
 const {symlink}=await import('node:fs/promises');const {root}=await setup(t);const launcher=join(root,'answer-link');await symlink(resolve('bin/cos-answer'),launcher);
 const result=await new Promise((resolve,reject)=>{const child=spawn(launcher,['--cos-root',root,'open','DEMO-101','1'],{cwd:root,env:{...process.env,CLAUDE_CODE_SESSION_ID:'lead-session'}});let stdout='';child.stdout.on('data',b=>stdout+=b);child.on('error',reject);child.on('close',code=>resolve({code,stdout}));});
 assert.equal(result.code,0);assert.match(result.stdout,/^open\tDEMO-101\t1\t/);
});
test('持ち主の開始時刻が変われば終了する',async t=>{
 const {args}=await setup(t);let reads=0;const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1},{alive:()=>true,processInfo:async()=>({start:++reads<3?'元':'別',parent:1,command:'claude'})});assert.equal(result.code,6);assert.match(result.reason,/変わりました/);
});

test('waitの終了案内はack後に未回答のwaitを再開してから適用する順番を示す',async t=>{
 const {args}=await setup(t);await ops.openAsk(args);await ops.putAnswer({...args,actor:{role:'cos',session:'cos-session'},choice:1});
 const result=await waitForAnswers({...args,ownerPid:123,intervalMs:10},dependencies);
 assert.equal(result.code,0);assert.match(result.stdout,/ack DEMO-101 1[^\n]*未回答[^\n]*wait DEMO-101[^\n]*適用を始め/);
});
for(const signal of ['SIGTERM','SIGINT'])test(`waitを${signal}で止めると未受領を明記して7で終わる`,async t=>{
 const {root,dir}=await setup(t),{chmod}=await import('node:fs/promises');const ps=join(root,'ps');await writeFile(ps,'#!/bin/bash\nif [ "$2" = "lstart=" ]; then echo start; else echo "1 shell"; fi\n');await chmod(ps,0o700);
 const child=spawn(process.execPath,['bin/cos-answer.js','--cos-root',root,'wait','DEMO-101','--owner-pid',String(process.pid),'--interval-ms','10'],{env:{...process.env,PATH:root+':'+process.env.PATH,CLAUDE_CODE_SESSION_ID:'lead-session'}});let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);const closed=new Promise(r=>child.once('close',r));t.after(async()=>{if(child.exitCode===null)child.kill();await closed;});
 await waitUntil(async()=>{if(child.exitCode!==null)throw Error(err);return heartbeat(dir).catch(()=>null);});child.kill(signal);assert.equal(await closed,7);assert.equal(out,'');assert.match(err,/答えは受け取っていません/);assert.match(err,/走らせ直/);assert.equal((await readdir(dir)).includes('wait.json'),false);
});
test('waitの起動中に停止した場合も点検失敗6ではなく未受領7を返す',async t=>{
 const {args}=await setup(t),controller=new AbortController();const result=await waitForAnswers({...args,ownerPid:123,signal:controller.signal},{...dependencies,processInfo:async()=>{controller.abort();throw Error('停止中の点検失敗');}});assert.equal(result.code,7);assert.equal(result.stdout,'');assert.match(result.reason,/答えは受け取っていません/);
});
test('open はスマホ承認フラグ不足を1行警告し成功と既存の終了コードを保つ',async t=>{const {root,dir,args}=await setup(t);const warning='警告: ask/1.md の aws sso login に --use-device-code --no-browser が付いていません。付けるとスマホのボードから承認できます';await writeFile(join(dir,'1.md'),'# ask/1 ログイン\n- 件: 作業の確認\n- 種類: 作業\n## 作業\n`! aws sso login --profile example`\n`! aws sso login`');const first=await run(root,['open','DEMO-101','1']);assert.equal(first.code,0);assert.equal(first.stderr,warning+'\n');assert.match(first.stdout,/open\tDEMO-101\t1/);const again=await run(root,['open','DEMO-101','1']);assert.equal(again.code,3);assert.equal(again.stderr,'');assert.equal((await ops.openAsk(args)).warnings?.length??0,0);for(const [number,command,warnings] of [[2,'aws sso login --use-device-code --no-browser',[]],[3,'aws sso login --use-device-code',['warning']],[4,'aws sso login --no-browser',['warning']]]){await writeFile(join(dir,number+'.md'),'# ask/'+number+' ログイン\n- 件: 作業の確認\n- 種類: 作業\n## 作業\n`! '+command+'`');const result=await ops.openAsk({...args,ask:number});assert.equal(result.code,'ok');assert.equal(result.warnings.length,warnings.length);if(warnings.length)assert.equal(result.warnings[0],warning.replace('ask/1.md','ask/'+number+'.md'));}});
test('open の already 経路も空の warnings 配列を返す',async t=>{const {args}=await setup(t);await ops.openAsk(args);assert.deepEqual((await ops.openAsk(args)).warnings,[]);});
