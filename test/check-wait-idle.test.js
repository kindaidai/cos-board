import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fixtureDirectory,fakeHerdr,readCalls} from './helpers.js';
import {eventDirectory} from '../src/watch/store.js';
import {runCheck} from '../src/check/run.js';
import {readSources} from '../src/io/read-sources.js';
import {readCheckExtras} from '../src/check/read-extras.js';
import {buildBoard} from '../src/judge/build-board.js';

const base='https://github.com/demo/backend/pull/',url=base+'42';
const now=Date.now(),ago=minutes=>new Date(now-minutes*60000).toISOString().slice(0,19)+'Z';
const report=(body='',state='need-external')=>'1\t'+ago(120)+'\t1\t'+state+'\tw1AV:p1\t待機 '+body+'\n';
const response=(...prs)=>({kind:'exited',exitCode:0,stdout:JSON.stringify({data:
 Object.fromEntries(prs.map((pullRequest,i)=>['p'+i,{pullRequest}]))})});
const mine={state:'OPEN',viewerDidAuthor:true};
async function setup(t,ref=''){
 const {root,directory,env}=await fixtureDirectory(t),stateDir=env.COS_BOARD_STATE_DIR;
 const task=join(root,'tasks/DEMO-101'),state=join(task,'state.md'),log=join(task,'report.log');
 const original=await readFile(state,'utf8');
 await writeFile(join(root,'ledger.md'),'## 進行中\n| ID | 状態 | workspace | PR |\n| --- | --- | --- | --- |\n| DEMO-101 | 外部待ち | w1AV | '+ref+' |\n');
 await writeFile(log,report());
 const data={result:{workspaces:[{workspace_id:'w1AV',number:1,label:'例'}],agents:[{
  workspace_id:'w1AV',pane_id:'w1AV:p1',agent:'claude',agent_session:'fixture-demo-session',agent_status:'idle',name:'DEMO-101'}]}};
 const stdout=JSON.stringify(data),options={cosRoot:root,stateDir,herdr:{list:async()=>({ok:true,stdout})}};
 const calls=join(directory,'gh.log'),config=join(directory,'config.json');
 await writeFile(config,JSON.stringify({prRepos:{backend:base}}));
 const cli=(gh=resolve('test/fixtures/fake-gh.js'),mode='ok')=>spawnSync(process.execPath,
  ['bin/cos-check.js','--herdr',fakeHerdr,'--cos-root',root,'--gh',gh],
  {encoding:'utf8',env:{...env,FAKE_HERDR_AGENTS:stdout,FAKE_HERDR_WORKSPACES:stdout,
   COS_BOARD_CONFIG:config,FAKE_GH_CALLS:calls,FAKE_GH_MODE:mode}});
 const cache=join(await eventDirectory(stateDir,root),'check-pr.json');
 const run=(deps={})=>runCheck({...options,ghPath:'gh'},{now:()=>now,sleep:async()=>{},readConfig:async()=>({}),...deps});
 const board=async()=>buildBoard(await readSources(options),new Date(now),{check:{extras:await readCheckExtras(options)}});
 return {root,state,log,original,cli,cache,run,board,calls};
}

test('CLIは台帳の略記を解決し、候補だけを1回取得して0600で控える',async t=>{
 const f=await setup(t,'backend#42');
 await writeFile(f.log,report('','working'));
 assert.doesNotMatch(f.cli().stdout,/wait-idle|check-error/);
 assert.deepEqual(await readCalls(f.calls),[]);
 await assert.rejects(stat(f.cache),{code:'ENOENT'});
 await writeFile(f.log,report());
 for(let i=0;i<2;i++){
  const result=f.cli();assert.equal(result.status,0,result.stdout);
 }
 const calls=await readCalls(f.calls);
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].body.variables,{o0:'demo',r0:'backend',n0:42});
 assert.match(calls[0].body.query,/state viewerDidAuthor/);
 assert.match(calls[0].body.query,/rateLimit/);
 assert.doesNotMatch(calls[0].body.query,/reviews|commits/);
 assert.equal((await stat(f.cache)).mode&0o777,0o600);
 const saved=JSON.parse(await readFile(f.cache));
 assert.equal(saved.version,1);assert.equal(saved.facts[url].mine,true);
 assert.equal(f.cli('none').status,0);
 assert.equal((await readCalls(f.calls)).length,1);
});

test('CLIは控えなしの失敗と--gh noneでURLを伏せて1を返す',async t=>{
 const f=await setup(t);await writeFile(f.log,report(url));
 for(const gh of ['none',undefined]){
  const r=f.cli(gh,'fail');assert.equal(r.status,1,r.stdout);
  assert.match(r.stdout,/^wait-idle\tDEMO-101\t.*PR の状態を読めない/);
  assert.doesNotMatch(r.stdout,/待機|github|check-error/);
 }
 assert.equal((await readCalls(f.calls)).length,1);
});

test('メモの前の状態報告のPRも残し、ボードにはwait-idleを出さない',async t=>{
 const f=await setup(t);
 await writeFile(f.log,report(url)+'2\t'+ago(119)+'\t1\tnote\tw1AV:p1\t'+base+'43\n');
 const b=await f.board();
 assert.deepEqual(b.columns[2].cards[0].prs.map(p=>p.url),[base+'43',url]);
 assert.deepEqual(b.checks,[]);
 const r=await f.run({gh:async()=>response(null,mine),readConfig:async()=>{throw Error('設定なし');}});
 assert.equal(r.code,0,r.stdout);
});

test('常駐は外部待ちに数えず、片付け中だけ待機を検査する',async t=>{
 const f=await setup(t),resident='- 常駐: はい\n'+f.original;
 await writeFile(f.state,resident);
 for(const state of ['done','need-external']){
  await writeFile(f.log,report('',state));
  const b=await f.board();
  assert.equal(b.columns[2].cards.length,0);assert.equal(b.columns[3].cards[0].rule,'10i');
  assert.equal((await f.run()).stdout,'');
 }
 for(const text of [f.original,resident]){
  await writeFile(f.state,text.replace('| 1 | ','| 1 | 閉じる前の片付け'));
  assert.match((await f.run()).stdout,/^wait-idle\tDEMO-101\t.*済んでいれば/);
 }
 await writeFile(f.state,resident.replace('主担当起動済み','中止予定'));
 assert.equal((await f.run()).stdout,'');
});

test('表外の新しい依頼への報告がなければ古い報告で常駐に戻さず10fにする',async t=>{
 const f=await setup(t);
 await writeFile(f.state,'- 常駐: はい\n'+f.original+'# 記録\n| 2 | 次 | 送信済み | 10:00 |\n');
 const card=(await f.board()).columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101');
 assert.equal(card.currentRequest,2);
 assert.equal(card.rule,'10f');
 assert.equal((await f.run()).stdout,'');
});

test('Bだけが候補の回を挟んでも、gh失敗時にAの控えでwait-idleを抑える',async t=>{
 const f=await setup(t),other=base+'43';
 await writeFile(f.log,report(url+' '+other));
 await f.run({gh:async()=>response(mine,mine)});
 assert.deepEqual(Object.keys(JSON.parse(await readFile(f.cache)).facts),[url,other]);
 await writeFile(f.log,report(other));
 assert.equal((await f.run({gh:async()=>response(mine)})).code,0);
 await writeFile(f.log,report(url));
 let query;
 const result=await f.run({now:()=>now+600001,gh:async body=>{query=body;throw Error('offline');}});
 assert.equal(query.variables.n0,42);
 assert.doesNotMatch(result.stdout,/wait-idle|check-error/);
});

test('PR控えは取得から7日ちょうどまで保存し、1ms超えたら除く',async t=>{
 const f=await setup(t);
 await writeFile(f.log,report(url));
 await f.run({gh:async()=>response(mine)});
 const week=7*86400000;
 for(const offset of [week,week+1]){
  await f.run({now:()=>now+offset,gh:async()=>({kind:'timeout'})});
  assert.deepEqual(Object.keys(JSON.parse(await readFile(f.cache)).facts),offset===week?[url]:[]);
 }
});

test('10分超で再取得し、全体失敗では古い値を維持し部分失敗だけ消す',async t=>{
 const f=await setup(t);await writeFile(f.log,report(url+' '+base+'43'));
 const merged={state:'MERGED',viewerDidAuthor:false};
 let calls=0;
 const gh=async()=>{calls++;return response(mine,merged);};
 await f.run({gh});
 await f.run({gh,now:()=>now+600000});
 assert.equal(calls,1);
 const saved=await readFile(f.cache,'utf8');
 const later=override=>f.run({now:()=>now+600001,gh:override});
 for(const failure of [{kind:'missing'},{kind:'timeout'},{exitCode:1,stdout:'{"errors":[{}]}'},{exitCode:0,stdout:'{'},{exitCode:0,stdout:'{"data":{},"errors":[{}]}'}]){
  const result=await later(async()=>failure);
  assert.equal(result.code,0,result.stdout);assert.equal(await readFile(f.cache,'utf8'),saved);
 }
 let query;
 const r=await later(async body=>{query=body;return response(null);});
 assert.deepEqual(query.variables,{o0:'demo',r0:'backend',n0:42});
 assert.match(r.stdout,/PR の状態を読めない/);
 assert.deepEqual(Object.keys(JSON.parse(await readFile(f.cache)).facts),[base+'43']);
 await writeFile(f.log,report(base+'43'));
 assert.match((await later(gh)).stdout,/済んでいれば/);
 assert.equal(calls,1);
});

test('壊れた控えとunreadableの再検査でもgh失敗は1回に限る',async t=>{
 const f=await setup(t);await f.run();await writeFile(f.cache,'{');
 await writeFile(f.log,report(url));
 let calls=0,reads=0;
 const result=await f.run({gh:async()=>{calls++;throw Error('offline');},readExtras:async args=>{
  const extras=await readCheckExtras(args);reads++;
  return {...extras,inbox:{ok:true,items:[],unreadable:true}};
 }});
 assert.equal(reads,2);assert.equal(calls,1);assert.equal(result.code,1);
 assert.match(result.stdout,/PR の状態を読めない/);
});

test('一度の問い合わせは50件までで、個別エラーと不正な形はそのPRだけ除く',async()=>{
 const {createPrFacts}=await import('../src/check/pr-facts.js');
 const urls=Array.from({length:51},(_,i)=>base+(i+1));
 let query;
 const facts=createPrFacts(new Map(),async body=>{
  query=body;
  const raw=response(...urls.map(()=>mine));
  const data=JSON.parse(raw.stdout).data;
  data.p1.pullRequest.viewerDidAuthor='true';
  return {...raw,stdout:JSON.stringify({data,errors:[{path:['p0','pullRequest']}]})};
 });
 const values=await facts.read(urls,new Date(now));
 assert.equal(query.variables.n49,50);
 assert.equal(query.variables.n50,undefined);
 assert.deepEqual([...values.keys()],urls.slice(2,50));
 const saved=facts.snapshot(now).facts;
 assert.deepEqual(Object.keys(saved),urls.slice(2,50));
 assert.deepEqual(saved[urls[2]],{state:'open',mine:true,at:new Date(now).toISOString()});
});

test('閉じた常駐はworkspaceやpaneに結び付けず検査行を出さない',async t=>{
 const f=await setup(t),ledger=join(f.root,'ledger.md');
 await writeFile(ledger,(await readFile(ledger,'utf8')).replace('w1AV','（閉じた）'));
 await writeFile(f.state,'- 常駐: はい\n'+f.original.replace(/^- workspace:.+$/m,'- workspace: （閉じた）').replace('主担当起動済み','稼働'));
 const b=await f.board(),card=b.columns[3].cards[0];
 assert.equal(card?.rule,'5b');
 assert.deepEqual([card.workspace,card.panes,card.canFocus,card.canClose],[null,[],false,false]);
 assert.equal((await f.run()).stdout,'');
});

test('カードは5件でも6件目の自分のopen PRを問い合わせて待機を除く',async t=>{
 const f=await setup(t),urls=[1,2,3,4,5,6].map(n=>base+n);
 await writeFile(f.log,report(urls.join(' ')));
 assert.deepEqual((await f.board()).columns[2].cards[0].prs.map(p=>p.url),urls.slice(0,5));
 let query;
 const r=await f.run({gh:async body=>{query=body;return response(null,null,null,null,null,mine);}});
 assert.equal(query.variables.n5,6);
 assert.equal(r.code,0,r.stdout);
});

test('現在の依頼の過去の状態報告だけを検査に加え、別依頼と古いメモは除く',async t=>{
 const f=await setup(t);
 await writeFile(f.state,f.original+'| 2 | 次 | 送信済み | 今日 |\n');
 await writeFile(f.log,report(base+'11','done')+
  '2\t'+ago(119)+'\t2\tworking\tw1AV:p1\t'+url+'\n'+
  '3\t'+ago(118)+'\t2\tnote\tw1AV:p1\t'+base+'44\n'+
  '4\t'+ago(117)+'\t2\tneed-external\tw1AV:p1\t待機\n');
 assert.deepEqual((await f.board()).columns[2].cards[0].prs,[]);
 let query;
 const r=await f.run({gh:async body=>{query=body;return response(mine);}});
 assert.deepEqual(query?.variables,{o0:'demo',r0:'backend',n0:42});
 assert.equal(r.code,0,r.stdout);
});

test('解決不能な略記は注意を添え、別に自分のopen PRがあれば出さない',async t=>{
 const f=await setup(t,'backend#42');
 assert.match((await f.run()).stdout,/^wait-idle.*PR の状態を読めない/);
 await writeFile(f.log,report(base+'43'));
 assert.equal((await f.run({gh:async()=>response(mine)})).stdout,'');
});

test('CLIはgh終了1の部分応答でも読めた自分のopen PRを採用する',async t=>{
 const f=await setup(t,'backend#42 backend#43');
 const r=f.cli(undefined,'partial');
 assert.equal(r.status,0,r.stdout);
 assert.deepEqual(Object.keys(JSON.parse(await readFile(f.cache)).facts),[url]);
});

test('PR控えの保存失敗時も検査結果を返しcheck-lastを更新する',async t=>{
 const f=await setup(t);
 await writeFile(f.log,report(url));
 const r=await f.run({gh:async()=>response(null),writeCache:async()=>{throw Error('保存失敗');}});
 assert.equal(r.code,1,r.stdout);
 assert.match(r.stdout,/^wait-idle.*PR の状態を読めない/);
 assert.equal(r.stderr,'');
 assert.equal(JSON.parse(await readFile(join(f.cache,'..','check-last.json'))).lines,1);
});

test('最後の報告が別依頼ならカードにだけ残し、検査には混ぜない',async t=>{
 const f=await setup(t);
 await writeFile(f.state,f.original+'| 2 | 次 | 送信済み | 今日 |\n');
 await writeFile(f.log,report().replace('\t1\tneed-external','\t2\tneed-external')+
  '2\t'+ago(119)+'\t1\tdone\tw1AV:p1\t'+url+'\n');
 assert.deepEqual((await f.board()).columns[2].cards[0].prs.map(p=>p.url),[url]);
 const r=await f.run({gh:async()=>response(mine)});
 assert.match(r.stdout,/^wait-idle.*済んでいれば/);
});

test('終了1でもdata内の個別の欠落は古い控えを消す',async t=>{
 const f=await setup(t);
 await writeFile(f.log,report(url));
 await f.run({gh:async()=>response(mine)});
 const r=await f.run({now:()=>now+600001,gh:async()=>({...response(null),exitCode:1})});
 assert.match(r.stdout,/PR の状態を読めない/);
});

test('全体のエラーが添えられた終了1でも読めたPRを残す',async t=>{
 const f=await setup(t);
 await writeFile(f.log,report(url));
 const body={data:{p0:{pullRequest:mine}},errors:[{message:'partial'}]};
 const r=await f.run({gh:async()=>({exitCode:1,stdout:JSON.stringify(body)})});
 assert.equal(r.code,0,r.stdout);
});
test('GitHubを読めない間の古い控えは6時間まで使い、それを超えたopenとclosedは状態不明にする',async()=>{
 const {createPrFacts}=await import('../src/check/pr-facts.js');
 const base=Date.parse('2026-12-01T00:00:00Z'),at=new Date(base).toISOString();
 const urls=['open','closed','merged'].map((_,i)=>`https://github.com/example/demo/pull/${i+1}`);
 const facts=new Map(urls.map((url,i)=>[url,{state:['open','closed','merged'][i],mine:true,at}]));
 const read=async ms=>[...(await createPrFacts(facts,async()=>{throw Error('timeout');}).read(urls,new Date(base+ms))).keys()];
 assert.deepEqual(await read(6*3600000),urls);
 assert.deepEqual(await read(6*3600000+1),[urls[2]]);
});

test('片付け中の規則10cでは常駐の印を検査まで引き継ぐ',async t=>{
 const f=await setup(t),cleanup=f.original.replace('| 1 | ','| 1 | 閉じる前の片付け');
 await writeFile(f.log,report('山田さんの返事待ち'));
 await writeFile(f.state,cleanup);
 assert.match((await f.run()).stdout,/^wait-unasked\tDEMO-101/m);
 await writeFile(f.state,'- 常駐: はい\n'+cleanup);
 const result=await f.run();
 assert.match(result.stdout,/^wait-idle\tDEMO-101/m);
 assert.doesNotMatch(result.stdout,/wait-unasked/);
});

test('CLIは主担当の印で60分超の待機を除き、猶予切れはボードに出さない',async t=>{
 const f=await setup(t);
 const marked=report('次に見る: '+ago(-60).slice(0,16));
 await writeFile(f.log,marked);
 assert.equal(f.cli().stdout,'');
 await writeFile(f.log,marked.replace('w1AV:p1','w1AV:p2'));
 assert.match(f.cli().stdout,/wait-idle.*報告した pane が今の主担当の pane と違います/);
 await writeFile(f.log,report('次に見る: '+ago(30).slice(0,16)));
 assert.match(f.cli().stdout,/wait-idle.*予約が消えていないか/);
 assert.deepEqual((await f.board()).checks,[]);
});
