import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,utimes,lstat,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {eventDirectory,createEventStore} from '../src/watch/store.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {fakeHerdr} from './helpers.js';
import {createHerdr} from '../src/io/herdr-cli.js';
const extraModule=await import('../src/check/read-extras.js').catch(()=>null),runner=await import('../src/check/run.js').catch(()=>null);
const now=new Date('2026-12-01T01:00:00Z'),old=new Date(+now-1200000);
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'cos-check-'));t.after(()=>rm(dir,{recursive:true,force:true}));const cosRoot=join(dir,'cos'),stateDir=join(dir,'state');await mkdir(cosRoot);await writeFile(join(cosRoot,'ledger.md'),'## 進行中\n| ID | 状態 |\n| --- | --- |\n');return {dir,cosRoot,stateDir,herdr:createHerdr({path:fakeHerdr})};}
async function read(f,other={}){assert.ok(extraModule,'readCheckExtras が未実装');return extraModule.readCheckExtras({...f,...other});}
async function run(f,deps={}){assert.ok(runner,'runCheck が未実装');return runner.runCheck(f,{now:()=>+now,...deps});}
const herdrEnv=f=>f.data?{FAKE_HERDR_AGENTS:JSON.stringify({result:f.data}),FAKE_HERDR_WORKSPACES:JSON.stringify({result:f.data})}:{};
const cli=(f,args=[],entry='bin/cos-check.js')=>new Promise((resolveResult,reject)=>{const child=spawn(entry.endsWith('.js')?process.execPath:entry,entry.endsWith('.js')?[entry,'--cos-root',f.cosRoot,'--herdr',fakeHerdr,...args]:['--cos-root',f.cosRoot,'--herdr',fakeHerdr,...args],{env:{...process.env,...herdrEnv(f),COS_BOARD_STATE_DIR:f.stateDir}});let stdout='',stderr='';child.stdout.on('data',s=>stdout+=s);child.stderr.on('data',s=>stderr+=s);child.on('error',reject);child.on('close',code=>resolveResult({code,stdout,stderr}));});
test('追加の読み取りは無い置き場を作らず、各項目がokを持つ',async t=>{const f=await fixture(t),e=await read(f);for(const v of Object.values(e))assert.equal(v.ok,true);assert.equal(e.events.used,false);assert.equal(e.watch.pid,null);assert.equal(e.lastCheck.at,null);await assert.rejects(lstat(f.stateDir),{code:'ENOENT'});});
test('控え一覧と印をそのまま照合し、壊れた控え・印・前回記録を失敗として返す',async t=>{
 const f=await fixture(t),store=await createEventStore(f.stateDir,{cosRoot:f.cosRoot}),key='report:DEMO-101:1:time',a=await store.saveBatch([key],old),b=await store.saveBatch([key],old);
 assert.equal(typeof store.listBatches,'function');assert.equal((await store.listBatches()).length,2);await store.markDone(b.id,now);
 let e=await read(f);assert.equal(e.events.used,true);assert.equal(e.events.batches.length,1);assert.ok(e.events.seen.has(key));
 const root=await eventDirectory(f.stateDir,f.cosRoot);for(const name of [`batch-${a.id}.json`,`done-${b.id}`,'check-last.json']){const path=join(root,name),saved=name==='check-last.json'?null:await readFile(path);await writeFile(path,'{broken');e=await read(f);assert.equal((name==='check-last.json'?e.lastCheck:e.events).ok,false);if(saved)await writeFile(path,saved);}
});
test('pidの生存とコマンド名を確認し、ボード用には10秒・psはpidごと30秒使い回す',async t=>{
 const f=await fixture(t);await writeFile(join(f.cosRoot,'watch.pid'),String(process.pid));await utimes(join(f.cosRoot,'watch.pid'),old,old);let calls=0,time=+now;
 const commandOf=async()=>{calls++;return 'node bin/cos-events.js';};assert.equal((await read(f,{commandOf})).watch.alive,true);assert.equal((await read(f,{commandOf:async()=> 'node unrelated.js'})).watch.alive,false);
 assert.ok(extraModule);const cached=extraModule.createCheckExtrasReader({...f,commandOf,now:()=>time});calls=0;
 const first=await cached();await writeFile(join(f.cosRoot,'watch.pid'),'999999999');assert.equal(await cached(),first);assert.equal(calls,1);
 time+=10001;assert.equal((await cached()).watch.alive,false);await writeFile(join(f.cosRoot,'watch.pid'),String(process.pid));time+=10001;assert.equal((await cached()).watch.alive,true);assert.equal(calls,1);
 time+=10001;await cached();assert.equal(calls,2);
});
test('Slack feedがある場合だけheartbeatを検査し、overrideとarchive一覧を読む',async t=>{const f=await fixture(t);await mkdir(join(f.cosRoot,'slack','feed'),{recursive:true});await mkdir(join(f.cosRoot,'archive','tasks','DEMO-101'),{recursive:true});let e=await read(f);assert.equal(e.slackWatch.enabled,true);assert.equal(e.slackWatch.at,null);assert.deepEqual(e.archive.ids,['DEMO-101']);const path=join(f.dir,'heartbeat');await writeFile(path,'');await utimes(path,old,old);e=await read(f,{slackHeartbeat:path});assert.equal(e.slackWatch.at,old.toISOString());await rm(path);await symlink(f.cosRoot,path);assert.equal((await read(f,{slackHeartbeat:path})).slackWatch.ok,false);});
test('CLIは正常なら無出力0、停止は修正まで繰り返し1、0600で前回時刻だけを書く',async t=>{
 const f=await fixture(t);let r=await cli(f);assert.equal(r.code,0,r.stderr);assert.equal(r.stdout,'');const root=await eventDirectory(f.stateDir,f.cosRoot);assert.deepEqual(await readdir(root),['check-last.json']);const last=JSON.parse(await readFile(join(root,'check-last.json')));assert.equal(last.version,1);assert.equal(last.lines,0);assert.equal((await lstat(join(root,'check-last.json'))).mode&0o777,0o600);
 await writeFile(join(f.cosRoot,'watch.pid'),'999999999');await utimes(join(f.cosRoot,'watch.pid'),old,old);
 for(let i=0;i<2;i++){r=await cli(f);assert.equal(r.code,1,r.stderr);assert.match(r.stdout,/^watch-dead\t-\t[^\n]+\n$/);}
 await rm(join(f.cosRoot,'watch.pid'));r=await cli(f);assert.equal(r.code,0);assert.equal(r.stdout,'');
 const link=join(f.dir,'check');await symlink(resolve('bin/cos-check'),link);assert.equal((await cli(f,[],link)).code,0);
});
test('同じ材料でCLI出力とboard.checksが一致し、unreadableは一秒後一度だけ再読込する',async t=>{
 const f=await fixture(t);await writeFile(join(f.cosRoot,'watch.pid'),'999999999');await utimes(join(f.cosRoot,'watch.pid'),old,old);
 const sources=await readSources(f),extras=await read(f),board=buildBoard(sources,now,{check:{extras}}),r=await run(f);
 assert.equal(r.stdout,board.checks.map(row=>[row.kind,row.id,row.message].join('\t')+'\n').join(''));assert.equal(r.code,1);
 let reads=0,sleeps=[];const broken={...sources,ledger:{kind:'missing'}};
 const retried=await run(f,{read:async()=>++reads===1?broken:sources,sleep:async ms=>sleeps.push(ms)});assert.equal(reads,2);assert.deepEqual(sleeps,[1000]);assert.doesNotMatch(retried.stdout,/unreadable/);
});
test('壊れた控え・前回記録・runChecksの例外・引数不正・使えない状態先は行を出して2',async t=>{
 const f=await fixture(t),store=await createEventStore(f.stateDir,{cosRoot:f.cosRoot}),batch=await store.saveBatch([],old),root=await eventDirectory(f.stateDir,f.cosRoot);
 for(const path of [join(root,`batch-${batch.id}.json`),join(root,'check-last.json')]){await writeFile(path,'broken');const r=await run(f);assert.equal(r.code,2);assert.match(r.stdout,/^check-error\t-\t/m);await rm(path);}
 const r=await run(f,{build:()=>{throw Error('broken\nline');}});assert.equal(r.code,2);assert.match(r.stdout,/^check-error\t-\t[^\n]+\n$/);
 const thrown=await run(f,{readExtras:async()=>{const e=await read(f);Object.defineProperty(e,'watch',{get(){throw Error('runChecks failure');}});return e;}});assert.equal(thrown.code,2);assert.match(thrown.stdout,/^check-error\t-\t[^\n]+\n$/);
 const bad=await cli(f,['--unknown']);assert.equal(bad.code,2);assert.match(bad.stdout,/^check-error\t-\t/m);
 await rm(f.stateDir,{recursive:true});await writeFile(f.stateDir,'file');const unavailable=await run(f);assert.equal(unavailable.code,2);assert.match(unavailable.stdout,/^check-error\t-\t/m);
});
test('board起動引数はslack-heartbeatをパスとして受け取る',async()=>{const {parseOptions}=await import('../src/io/options.js');assert.equal(parseOptions(['--slack-heartbeat','~/heartbeat'],'/demo').slackHeartbeat,'/demo/heartbeat');});
async function startBoard(t,f,args=[],env={}){
 const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--answers','off','--notify','none','--cos-root',f.cosRoot,'--herdr',fakeHerdr,...args],{env:{...process.env,...herdrEnv(f),COS_BOARD_GH:'none',COS_BOARD_STATE_DIR:f.stateDir,...env}});let stderr='',out='';child.stderr.on('data',s=>stderr+=s);
 const closed=new Promise(r=>child.on('close',r));t.after(async()=>{child.kill();await closed;});
 return new Promise((res,rej)=>{child.stdout.on('data',s=>{out+=s;if(out.includes('\n'))res(out.split('\n')[0]);});child.on('exit',code=>rej(Error('board '+code+' '+stderr)));});
}
test('cos-check未実行でもAPIに停止のerror帯を出し、同じ材料のCLI行と一致する',async t=>{
 const f=await fixture(t);await writeFile(join(f.cosRoot,'watch.pid'),'999999999');await utimes(join(f.cosRoot,'watch.pid'),old,old);
 const url=await startBoard(t,f),board=await (await fetch(url+'/api/board')).json();assert.equal(board.checks?.[0].kind,'watch-dead');assert.ok(board.alerts.some(a=>a.level==='error'&&a.message.includes('見落としの検査: ')));
 const r=await cli(f);assert.equal(r.stdout,board.checks.map(row=>[row.kind,row.id,row.message].join('\t')+'\n').join(''));
});
test('APIは壊れた追加記録でも落ちずcheck-errorのerror帯を返す',async t=>{
 const f=await fixture(t);await createEventStore(f.stateDir,{cosRoot:f.cosRoot});const root=await eventDirectory(f.stateDir,f.cosRoot);await writeFile(join(root,'check-last.json'),'broken');
 const url=await startBoard(t,f),response=await fetch(url+'/api/board');assert.equal(response.status,200);const b=await response.json();assert.equal(b.checks?.[0].kind,'check-error');assert.ok(b.alerts.some(a=>a.level==='error'&&a.message.includes('見落としの検査: ')));
});
test('doneで消えた直近の控えもwatch-deadの5分の猶予に使う',async t=>{
 const f=await fixture(t);await writeFile(join(f.cosRoot,'watch.pid'),'999999999');await utimes(join(f.cosRoot,'watch.pid'),old,old);
 const store=await createEventStore(f.stateDir,{cosRoot:f.cosRoot}),batch=await store.saveBatch(['report:cos:1:time'],new Date(+now-60000));await store.markDone(batch.id,now);
 const r=await run(f);assert.equal(r.code,0,r.stdout);assert.equal(r.stdout,'');
});
test('既定のheartbeatは途中のsymlinkをたどらない',async t=>{
 const f=await fixture(t);await mkdir(join(f.cosRoot,'slack','feed'),{recursive:true});const other=join(f.dir,'outside');await mkdir(join(other,'slack-mention-watch','watch'),{recursive:true});await writeFile(join(other,'slack-mention-watch','watch','last_checked.txt'),'');await symlink(other,join(f.cosRoot,'tasks'));
 assert.equal((await read(f)).slackWatch.ok,false);
});
test('残る種類もCLIとボードが同じ行を繰り返し返し、直すと消える',async t=>{
 const f=await fixture(t);await writeFile(join(f.cosRoot,'ledger.md'),'## 進行中\n| ID | 状態 | workspace |\n| --- | --- | --- |\n| DEMO-101 | 作業中 | w1AV |\n');
 await mkdir(join(f.cosRoot,'tasks','DEMO-101'),{recursive:true});await writeFile(join(f.cosRoot,'tasks','DEMO-101','state.md'),await readFile(new URL('./fixtures/cos/tasks/DEMO-101/state.md',import.meta.url)));
 await mkdir(join(f.cosRoot,'slack','feed'),{recursive:true});await mkdir(join(f.cosRoot,'archive','tasks','DEMO-101'),{recursive:true});
 const store=await createEventStore(f.stateDir,{cosRoot:f.cosRoot}),key='report:DEMO-101:1:time',batch=await store.saveBatch([key],old),root=await eventDirectory(f.stateDir,f.cosRoot);
 await writeFile(join(root,'check-last.json'),JSON.stringify({version:1,at:old.toISOString(),lines:0}));
 let result=await run(f);assert.equal(result.code,1,result.stdout);assert.match(result.stdout,/^check-gap\t-/m);assert.match(result.stdout,/^slack-watch-stale\t-/m);assert.match(result.stdout,new RegExp('^batch-pending\\t'+batch.id,'m'));assert.match(result.stdout,/^id-reused\tDEMO-101/m);
 const first=result.stdout.split('\n').filter(line=>!line.startsWith('check-gap'));
 result=await run(f);assert.deepEqual(result.stdout.split('\n'),first); // 前回時刻の更新でcheck-gapだけ消える
 const board=buildBoard(await readSources(f),now,{check:{extras:await read(f)}});assert.equal(result.stdout,board.checks.map(row=>[row.kind,row.id,row.message].join('\t')+'\n').join(''));
 const overlap=await store.saveBatch([key],old);await store.markDone(overlap.id,now);await rm(join(f.cosRoot,'slack'),{recursive:true});await rm(join(f.cosRoot,'archive'),{recursive:true});await writeFile(join(f.cosRoot,'watch.pid'),String(process.pid));
 result=await run({...f,commandOf:async()=> 'cos-events'},{readExtras:options=>read(f,{...options,commandOf:async()=> 'cos-events'})});assert.equal(result.code,0,result.stdout);assert.equal(result.stdout,'');assert.ok((await store.listBatches()).some(b=>b.id===batch.id));
 await writeFile(join(f.cosRoot,'tasks','DEMO-101','report.log'),'秘密の壊れた行\n');result=await run(f,{sleep:async()=>{},readExtras:options=>read(f,{...options,commandOf:async()=> 'cos-events'})});assert.equal(result.code,1);assert.match(result.stdout,/^unreadable\tDEMO-101\t/m);assert.doesNotMatch(result.stdout,/秘密/);
});
test('blockedのpaneがあっても実物のreadを呼ばず、「見た」を同じ状態先から読む',async t=>{
 const f=await fixture(t);let paneReads=0,observed=null;const herdr={list:async kind=>{const result=await f.herdr.list(kind);if(kind==='agent'){const value=JSON.parse(result.stdout);for(const agent of value.result.agents)agent.agent_status='blocked';return {...result,stdout:JSON.stringify(value)};}return result;},read:async()=>{paneReads++;throw Error('画面を読んだ');}};
 await mkdir(f.stateDir);await writeFile(join(f.stateDir,'slack-seen.json'),JSON.stringify({version:1,seen:{'C0DEMO0001:1796088188.247079':now.toISOString()}}));
 const result=await run({...f,herdr},{build:(sources,time,options)=>{observed=options.slackSeen;return buildBoard(sources,time,options);}});assert.equal(result.code,0,result.stdout);assert.equal(paneReads,0);assert.equal(observed.get('C0DEMO0001:1796088188.247079'),now.toISOString());
});
const taskState=(summary='作業する',delivery='送信済み')=>`# 状態\n- 段階: 主担当起動済み\n- workspace: w1AV\n- 主担当: 名前 DEMO-101 / pane w1AV:p1 / agent claude / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 1 | ${summary} | ${delivery} |\n`;
const taskReport=(state,time='2026-12-01T09:00:00+0900',body='秘密の報告')=>`1\t${time}\t1\t${state}\tw1AV:p1\t${body}\n`;
async function taskFixture(t){
 const f=await fixture(t);await writeFile(join(f.cosRoot,'ledger.md'),'## 進行中\n| ID | 状態 | workspace |\n| --- | --- | --- |\n| DEMO-101 | 作業中 | w1AV |\n');
 const taskDir=join(f.cosRoot,'tasks','DEMO-101');await mkdir(taskDir,{recursive:true});await writeFile(join(taskDir,'state.md'),taskState());await writeFile(join(taskDir,'lead'),'lead-session\n');await writeFile(join(taskDir,'brief.md'),'');
 const data={workspaces:[{workspace_id:'w1AV',number:1,label:'デモ'}],agents:[{workspace_id:'w1AV',pane_id:'w1AV:p1',agent:'claude',agent_session:'lead-session',agent_status:'idle',name:'DEMO-101'}]};
 const herdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:data})}),read:async()=>({ok:false})};
 return {...f,taskDir,herdr,data};
}
const linesOf=board=>board.checks.map(row=>[row.kind,row.id,row.message].join('\t')+'\n').join('');
test('補正後の10g・10d・14をCLIと帯で共有し、問いの規則11なら出さない',async t=>{
 const f=await taskFixture(t),path=join(f.taskDir,'report.log');
 for(const [kind,state,summary,rule] of [['cleanup-unsent','done','作業する','10g'],['ledger-not-done','done','閉じる前の片付けをする','10d'],['stalled','working','作業する','14']]){
  await writeFile(join(f.taskDir,'state.md'),taskState(summary));await writeFile(path,taskReport(state));const sources=await readSources(f),board=buildBoard(sources,now,{check:{extras:await read(f)}}),r=await run(f);
  assert.equal(board.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101').rule,rule);assert.equal(r.code,1,r.stdout);assert.equal(r.stdout,linesOf(board));assert.match(r.stdout,new RegExp('^'+kind+'\\tDEMO-101\\t'));assert.doesNotMatch(r.stdout,/秘密/);assert.ok(board.alerts.some(a=>a.level==='warn'&&a.message==='見落としの検査: DEMO-101 '+board.checks[0].message));
  if(kind==='ledger-not-done')continue; // 規則10dは完了列なので既存の補正11の対象外
  await mkdir(join(f.taskDir,'ask'),{recursive:true});await writeFile(join(f.taskDir,'ask','1.md'),'# ask/1 確認\n## 問い\n秘密の問い\n');const overlaid=buildBoard(await readSources(f),now,{check:{extras:await read(f)}});assert.equal(overlaid.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101').rule,'11');assert.equal(overlaid.checks.some(c=>c.kind===kind),false);await rm(join(f.taskDir,'ask'),{recursive:true});
 }
});
test('need-userの参照先は回答済みでもファイルが読めなければ検査に出す',async t=>{
 const f=await taskFixture(t),{openAsk,putAnswer,ackAnswer}=await import('../src/answer/operations.js');await mkdir(join(f.taskDir,'ask'));await writeFile(join(f.taskDir,'ask','1.md'),'# ask/1 確認\n- 依頼: 1\n- 件: 対応の確認\n## 問い\n秘密の問い\n## 選択肢\n1. はい\n2. いいえ\n');
 const args={cosRoot:f.cosRoot,id:'DEMO-101',ask:1,actor:{role:'lead',session:'lead-session'},now};assert.equal((await openAsk(args)).code,'ok');assert.equal((await putAnswer({...args,choice:1})).code,'ok');assert.equal((await ackAnswer(args)).code,'ok');
 await writeFile(join(f.taskDir,'report.log'),taskReport('need-user','2026-12-01T09:59:59+0900','ask/1 を確認'));await rm(join(f.taskDir,'ask','1.md'));await mkdir(join(f.taskDir,'ask','1.md'));
 const r=await run(f);assert.equal(r.code,1,r.stdout);assert.match(r.stdout,/^need-user-no-ask\tDEMO-101\t/m);
});
const slackItem=(extra={})=>({v:1,id:'C0DEMO0001:1796088188.247079',at:'2026-12-01T00:40:00Z',to:'me',channel:'#demo',external:false,postedAt:'2026-12-01T00:40:00Z',needs:'me',related:['DEMO-101'],summary:'秘密のSlack本文',url:'https://example.slack.com/archives/C0DEMO0001/p1796088188247079',...extra});
async function writeSlack(f,records){await mkdir(join(f.cosRoot,'slack','feed'),{recursive:true});await writeFile(join(f.cosRoot,'slack','feed','2026-12-01.jsonl'),records.map(record=>JSON.stringify(record)+'\n').join(''));const heartbeat=join(f.cosRoot,'heartbeat');await writeFile(heartbeat,'');return heartbeat;}
const safeDeps=f=>({readExtras:options=>read(f,{...options,commandOf:async()=> 'cos-events'})});
test('+0900の状態報告をcos-eventsの鍵と同じUTC時刻で照合し、doneの後に未確認を解消する',async t=>{
 const f=await taskFixture(t),{items}=await import('../src/watch/items.js'),{parseReportLog}=await import('../src/parse/report-log.js'),{reportKey}=await import('../src/watch/items.js');
 f.slackHeartbeat=await writeSlack(f,[slackItem()]);const rtext=taskReport('need-external','2026-12-01T09:49:00+0900','秘密 1796088188.247079');await writeFile(join(f.taskDir,'report.log'),rtext);
 const parsed=parseReportLog(rtext).value[0],key=reportKey('DEMO-101',parsed);assert.equal(key,'report:DEMO-101:1:2026-12-01T00:49:00.000Z');assert.equal(items({rows:[{id:'DEMO-101'}],tasks:{'DEMO-101':{report:{kind:'text',text:rtext}}}},now)[0].key,key);
 let result=await run(f);assert.equal(result.code,1,result.stdout);assert.match(result.stdout,/^slack-unreported\tC0DEMO0001:1796088188.247079\t.*未確認/m);assert.doesNotMatch(result.stdout,/slack-unrouted|秘密/);
 const store=await createEventStore(f.stateDir,{cosRoot:f.cosRoot}),batch=await store.saveBatch([key],now);await store.markDone(batch.id,now);await writeFile(join(f.cosRoot,'watch.pid'),String(process.pid));
 result=await run(f,safeDeps(f));assert.equal(result.code,0,result.stdout);assert.equal(result.stdout,'');
 await writeFile(join(f.taskDir,'report.log'),taskReport('working','2026-12-01T09:49:00+0900','1796088188.247079'));result=await run(f,safeDeps(f));assert.match(result.stdout,/slack-unreported/);assert.match(result.stdout,/状態報告にありません/);assert.doesNotMatch(result.stdout,/slack-unrouted/);
});
function recentSlackItem(extra){
 const at=new Date(Date.now()-20*60000).toISOString();
 return slackItem({at,postedAt:at,...extra});
}
test('表示50件の外のSlackもCLIとAPIで一致し、null・空のrelatedも報告検査に含める',async t=>{
 const f=await taskFixture(t);const records=Array.from({length:53},(_,i)=>recentSlackItem({id:`C0DEMO0001:1796088188.${String(i).padStart(6,'0')}`,url:`https://example.slack.com/archives/C0DEMO0001/p1796088188${String(i).padStart(6,'0')}`,related:i===51?null:i===52?[]:['DEMO-101']}));
 const heartbeat=await writeSlack(f,records),url=await startBoard(t,f,['--slack-heartbeat',heartbeat]),board=await(await fetch(url+'/api/board')).json(),result=await cli(f,['--slack-heartbeat',heartbeat]);
 assert.equal(result.code,1,result.stderr);assert.equal(board.slack.items.length,50);assert.equal(board.slack.omitted,1);assert.equal(board.checks.filter(c=>c.kind==='slack-unreported').length,53);assert.equal(board.checks.filter(c=>c.kind==='slack-unrouted').length,51);assert.equal(result.stdout,linesOf(board));assert.doesNotMatch(result.stdout,/秘密/);
 assert.ok(board.alerts.some(a=>a.message.includes('ほか 99 件'))); // 104件のうち5行と「ほか」
});
test('保存済みの「見た」はCLIとボードの両方のSlack検査を消す',async t=>{
 const f=await taskFixture(t),record=recentSlackItem(),heartbeat=await writeSlack(f,[record]);await mkdir(f.stateDir);await writeFile(join(f.stateDir,'slack-seen.json'),JSON.stringify({version:1,seen:{[record.id]:new Date().toISOString()}}));
 const result=await cli(f,['--slack-heartbeat',heartbeat]);assert.equal(result.code,0,result.stdout);assert.equal(result.stdout,'');
 const url=await startBoard(t,f,['--slack-heartbeat',heartbeat]),board=await(await fetch(url+'/api/board')).json();assert.deepEqual(board.checks,[]);assert.equal(board.slack.items[0].seen,true);
});
test('need-userの問い・workspace消滅も実CLIで繰り返し検出し、直したら消える',async t=>{
 const f=await taskFixture(t);await writeFile(join(f.taskDir,'report.log'),taskReport('need-user','2026-12-01T09:00:00+0900','秘密の報告'));for(let i=0;i<2;i++){const result=await cli(f);assert.equal(result.code,1,result.stdout);assert.match(result.stdout,/^need-user-no-ask\tDEMO-101\t/m);}
 await mkdir(join(f.taskDir,'ask'));await writeFile(join(f.taskDir,'ask','1.md'),'# ask/1 確認\n## 問い\n秘密の問い\n');await writeFile(join(f.taskDir,'report.log'),taskReport('need-user','2026-12-01T09:00:00+0900','ask/1 を確認'));assert.equal((await cli(f)).stdout,'');
 f.data.workspaces=[];for(let i=0;i<2;i++){const result=await cli(f);assert.match(result.stdout,/^workspace-missing\tDEMO-101\t/m);assert.doesNotMatch(result.stdout,/秘密/);}
 f.data.workspaces=[{workspace_id:'w1AV',number:1,label:'デモ'}];assert.equal((await cli(f)).stdout,'');
});
test('taskとcosの受領済み記録を読み、ackから15分超で検出してappliedで消す',async t=>{
 const f=await taskFixture(t),{openAsk,putAnswer,ackAnswer,markApplied}=await import('../src/answer/operations.js');await writeFile(join(f.cosRoot,'cos.state'),'session=cos-session\n');const all=[];
 for(const id of ['DEMO-101','cos']){
  const dir=join(f.cosRoot,'tasks',id,'ask'),session=id==='cos'?'cos-session':'lead-session';await mkdir(dir,{recursive:true});await writeFile(join(dir,'../lead'),session+'\n');await writeFile(join(dir,'1.md'),'# ask/1 確認\n- 件: 対応の確認\n## 問い\n秘密の問い\n## 選択肢\n1. はい\n2. いいえ\n');
  const args={cosRoot:f.cosRoot,id,ask:1,actor:{role:'lead',session},now:old};assert.equal((await openAsk(args)).code,'ok');assert.equal((await putAnswer({...args,choice:1})).code,'ok');assert.equal((await ackAnswer(args)).code,'ok');all.push(args);
 }
 const result=await run(f);assert.equal(result.code,1,result.stdout);assert.deepEqual(result.stdout.trim().split('\n').map(line=>line.split('\t').slice(0,2)),[['ack-not-applied','cos'],['ack-not-applied','DEMO-101']]);
 for(const args of all)assert.equal((await markApplied({...args,now})).code,'ok');assert.equal((await run(f)).stdout,'');
});
test('表示用に省いた古い参照先も存在を確かめ、検査のためにカードの問い一覧を増やさない',async t=>{
 const f=await taskFixture(t);await mkdir(join(f.taskDir,'ask'));for(let n=1;n<=31;n++)await writeFile(join(f.taskDir,'ask',n+'.md'),`# ask/${n} 確認\n## 問い\n秘密の問い\n`);
 await writeFile(join(f.taskDir,'report.log'),taskReport('need-user','2026-12-01T09:59:59+0900','ask/1 を確認'));let sources=await readSources(f);assert.equal(sources.tasks['DEMO-101'].asks.files.some(file=>file.name==='1.md'),false);
 assert.doesNotMatch((await run(f)).stdout,/need-user-no-ask/);
 await rm(join(f.taskDir,'ask','1.md'));const result=await run(f);assert.match(result.stdout,/^need-user-no-ask\tDEMO-101\t/m);
});
test('深夜JSTの報告を前日のUTCキーで照合し、日をまたぐSlack投稿を検査する',async t=>{
 const f=await taskFixture(t),record=slackItem({at:'2026-11-30T15:02:00Z',postedAt:'2026-11-30T14:59:00Z',postedUntil:'2026-11-30T15:02:00Z'});f.slackHeartbeat=await writeSlack(f,[record]);
 f.data.agents[0].agent_status='working'; // 日付をまたぐ照合に絞り、長時間の外部待ちを作らない
 await writeFile(join(f.taskDir,'report.log'),taskReport('need-external','2026-12-01T00:01:00+0900','1796088188.247079'));
 const sources=await readSources(f),board=buildBoard(sources,now,{check:{extras:await read(f)}}),result=await run(f);assert.equal(result.stdout,linesOf(board));assert.match(result.stdout,/^slack-unreported\t.*未確認/m);assert.doesNotMatch(result.stdout,/slack-unrouted/);
 const {parseReportLog}=await import('../src/parse/report-log.js'),{reportKey}=await import('../src/watch/items.js'),key=reportKey('DEMO-101',parseReportLog(sources.tasks['DEMO-101'].report.text).value[0]);assert.equal(key,'report:DEMO-101:1:2026-11-30T15:01:00.000Z');
 const store=await createEventStore(f.stateDir,{cosRoot:f.cosRoot}),batch=await store.saveBatch([key],now);await store.markDone(batch.id,now);await writeFile(join(f.cosRoot,'watch.pid'),String(process.pid));assert.equal((await run(f,safeDeps(f))).stdout,'');
});
test('Herdrのagent行が壊れた回は10dにもcleanup-unsentにもworkspace-missingにもしない',async t=>{
 const f=await taskFixture(t);f.data.agents.push({workspace_id:'w1AV'});await writeFile(join(f.taskDir,'report.log'),taskReport('done'));
 for(const summary of ['作業する','閉じる前の片付けをする']){
  await writeFile(join(f.taskDir,'state.md'),taskState(summary));const sources=await readSources(f),board=buildBoard(sources,now,{check:{extras:await read(f)}});assert.equal(board.herdr.ok,true);assert.equal(board.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101').rule,'7');assert.equal(board.checks.some(row=>['cleanup-unsent','ledger-not-done','workspace-missing'].includes(row.kind)),false);
  const result=await run(f,{sleep:async()=>{}});assert.equal(result.code,1,result.stdout);assert.match(result.stdout,/^unreadable\therdr\t/m);assert.doesNotMatch(result.stdout,/cleanup-unsent|ledger-not-done|workspace-missing/);
 }
});

test('fix1-1: nonempty ask without headings is usable for need-user-no-ask',async t=>{
 const f=await taskFixture(t);await mkdir(join(f.taskDir,'ask'));const path=join(f.taskDir,'ask/1.md');await writeFile(join(f.taskDir,'report.log'),taskReport('need-user',undefined,'ask/1.md 確認'));
 for(const body of ['見出しなしの質問',' ']){await writeFile(path,body);assert.doesNotMatch((await run(f)).stdout,/need-user-no-ask/);}
 await writeFile(path,'');assert.match((await run(f)).stdout,/need-user-no-ask/);await rm(path);assert.match((await run(f)).stdout,/need-user-no-ask/);
});

test('fix1-2: supplemental ask reads only follow a live need-user report',async t=>{
 const f=await taskFixture(t);await writeFile(join(f.taskDir,'report.log'),taskReport('need-user',undefined,'ask/1.md 確認'));
 assert.deepEqual((await readSources(f)).tasks['DEMO-101'].checkAsks.map(f=>f.name),['1.md']);
 for(const state of ['下書き','完了']){await writeFile(join(f.cosRoot,'ledger.md'),`## 進行中\n| ID | 状態 | workspace |\n| --- | --- | --- |\n| DEMO-101 | ${state} | w1AV |\n`);assert.deepEqual((await readSources(f)).tasks['DEMO-101'].checkAsks,[]);}
 await writeFile(join(f.cosRoot,'ledger.md'),'## 進行中\n| ID | 状態 | workspace |\n| --- | --- | --- |\n| DEMO-101 | 作業中 | w1AV |\n');
 await writeFile(join(f.taskDir,'state.md'),taskState().replace('| 1 |','| 2 |'));assert.deepEqual((await readSources(f)).tasks['DEMO-101'].checkAsks,[]);
});

test('fix1-3: board extras rejection preserves the IO failure reason',async t=>{
 const f=await fixture(t),preload=join(f.dir,'fail-extras.mjs');
 await writeFile(preload,`import {registerHooks} from 'node:module';
registerHooks({load(url,context,nextLoad){if(url.endsWith('/src/check/read-extras.js'))return {format:'module',shortCircuit:true,source:"export function createCheckExtrasReader(){return async()=>{throw Error('追加IO固有の原因')};}"};return nextLoad(url,context);}});`);
 const url=await startBoard(t,f,[],{NODE_OPTIONS:`--import=${preload}`}),b=await (await fetch(url+'/api/board')).json();assert.ok(b.checks.some(row=>row.kind==='check-error'&&row.message.includes('追加IO固有の原因')));assert.ok(b.alerts.some(a=>a.level==='error'&&a.message.includes('追加IO固有の原因')));
});

test('archive の移動時刻にはフォルダの mtime ではなく ctime を使う',async t=>{
 const f=await fixture(t),path=join(f.cosRoot,'archive','tasks','DEMO-102');
 await mkdir(path,{recursive:true});await utimes(path,old,old);
 const {archive}=await read(f);
 assert.equal(archive.movedAt?.['DEMO-102'],(await lstat(path)).ctime.toISOString());
 assert.equal(Object.getPrototypeOf(archive.movedAt),null);
});

test('起点以降かつ14日以内のarchiveの3本文を毎回読み、見張り・中止・欠落・読めないファイルを区別',async t=>{
 const f=await fixture(t),dir=join(f.cosRoot,'archive','tasks'),file=join(f.cosRoot,'slack','triage.jsonl');
 const url=n=>'https://a.slack.com/archives/C'+n+'/p1798199591421519',id=n=>'C'+n+':1798199591.421519';
 for(const name of ['a','bad','cancel','slack-mention-watch'])await mkdir(join(dir,name),{recursive:true});
 for(const [i,name] of ['brief.md','state.md','report.log'].entries())await writeFile(join(dir,'a',name),url(i));
 await writeFile(join(dir,'cancel','state.md'),'- 段階: 中止予定\n'+url(4));await writeFile(join(dir,'slack-mention-watch','report.log'),url(5));
 await symlink(join(dir,'a','brief.md'),join(dir,'bad','brief.md'));
 const e=await read(f);assert.equal(e.slackTriage.since,null);assert.equal(e.archive.slackIds,undefined);
 await mkdir(join(f.cosRoot,'slack'));const start=ms=>writeFile(file,JSON.stringify({v:1,kind:'since',at:new Date(ms).toISOString()}));
 await start(Date.now()+1000);assert.deepEqual((await read(f)).archive.slackIds,[]);
 await start(Date.now()-86400000);assert.deepEqual((await read(f,{now:()=>Date.now()+15*86400000})).archive.slackIds,[]);
 const load=extraModule.createCheckExtrasReader({...f,cacheMs:0}),a=(await load()).archive;
 assert.deepEqual(a.slackIds.sort(),[0,1,2].map(id));assert.deepEqual(a.slackUnreadable,['bad']);
 await writeFile(join(dir,'a','brief.md'),url(3)+' '+url(1));assert.deepEqual((await load()).archive.slackIds.sort(),[1,2,3].map(id));
 await writeFile(file,'{');assert.equal((await read(f)).slackTriage.ok,false);
});
test('現役を読み終えてから追加記録を読む',async t=>{
 const f=await fixture(t),order=[];
 await run(f,{read:async()=>{await Promise.resolve();order.push('read');},readExtras:async()=>{order.push('extras');},build:()=>({checks:[]})});
 assert.deepEqual(order,['read','extras']);
});
