import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {syncFs} from '../src/io/fs-backend.js';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {setup,question} from './answer-helpers.js';
import * as ops from '../src/answer/operations.js';
import {readAskRecords} from '../src/answer/store.js';
import {readSources} from '../src/io/read-sources.js';
import {taskAsks} from '../src/judge/task-asks.js';
import {buildBoard} from '../src/judge/build-board.js';
import {overlay} from '../src/judge/overlay.js';
import {answerability} from '../src/answer/answerability.js';
import {waitForAnswers} from '../src/answer/wait.js';
const info={start:'開始',parent:1,command:'claude'},now=new Date('2026-11-30T00:00:00Z');
const error=()=>Object.assign(new Error('一時的\nな I/O エラー'),{code:'EIO'});
function mockFs(t,name,fn){const original=fs[name];t.mock.method(fs,name,(...args)=>fn(original,...args));syncBuiltinESMExports();t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});}
const run=(root,args,extra={})=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,[...extra.nodeArgs??[],'bin/cos-answer.js','--cos-root',root,...args],{env:{...process.env,CLAUDE_CODE_SESSION_ID:extra.session??'lead-session'}});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));});
const text=text=>({kind:'text',text});
const herdr={ok:true,agents:[{name:'DEMO-101',workspace_id:'wD1',pane_id:'wD1:p1',agent:'claude',agent_session:'lead-session',agent_status:'working'}],workspaces:[{workspace_id:'wD1',number:1,label:'デモ'}]};
const fakeHerdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:{[kind==='agent'?'agents':'workspaces']:kind==='agent'?herdr.agents:herdr.workspaces}})})};
async function boardSetup(t){const f=await setup(t);await fs.writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | wD1 |\n');await fs.writeFile(join(f.dir,'../state.md'),'- 段階: 稼働\n- workspace: wD1\n- 主担当: 名前 DEMO-101 / pane wD1:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 3 | 作業 | 受領済み |\n');await fs.writeFile(join(f.dir,'../brief.md'),'');await fs.writeFile(join(f.dir,'../report.log'),'1\t2026-11-30T00:00:00Z\t3\tworking\twD1:p1\t作業');return f;}
const cardOf=b=>b.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101');
function signal(t){const c=new AbortController(),timer=setTimeout(()=>c.abort(),20000);t.after(()=>{c.abort();clearTimeout(timer);});return c.signal;}

test('J1 無効時は旧経路も新経路も回答不可理由を付けない',async t=>{
 const {root,args}=await boardSetup(t);let sources=await readSources({cosRoot:root,herdr:fakeHerdr});
 let card=cardOf(buildBoard(sources,now));assert.equal(card.asks[0].canAnswer,false);assert.equal(card.asks[0].answerBlocked,null);
 await ops.openAsk(args);sources=await readSources({cosRoot:root,herdr:fakeHerdr});card=cardOf(buildBoard(sources,now));assert.equal(card.asks[0].answerBlocked,null);
 assert.equal(buildBoard(sources,now).turns[0].answerBlocked,null);
});
test('J2 protocol2 waitingは古くせず、旧経路の印だけがある混在は推測を残す',async t=>{
 const {root,args,dir}=await boardSetup(t);await ops.openAsk(args);
 let card=cardOf(buildBoard(await readSources({cosRoot:root,herdr:fakeHerdr}),now));assert.equal(card.asks[0].stale,false);assert.equal(card.rule,'11');
 await fs.writeFile(join(dir,'../brief.md'),'# ask/1 への答え');card=cardOf(buildBoard(await readSources({cosRoot:root,herdr:fakeHerdr}),now));assert.equal(card.asks[0].state,'waiting');assert.equal(card.asks[0].stale,true);
});
test('J3 一覧の読み取り失敗をボードのerrorsに残し、pendingとcleanupは失敗する',async t=>{
 const {root,dir,args}=await boardSetup(t);await ops.openAsk(args);
 mockFs(t,'readdir',async(original,path,...rest)=>{if(path===dir)throw error();return original(path,...rest);});
 const records=await readAskRecords(root,args.id);assert.ok(records.errors?.length);
 const board=buildBoard(await readSources({cosRoot:root,herdr:fakeHerdr}),now);assert.ok(cardOf(board).askError);
 await assert.rejects(ops.pending(root,args.id),{code:'EIO'});
 assert.equal((await ops.cleanup({...args,actor:{role:'cos',session:'cos-session'}})).code,'storage');
});
test('J3 CLIは一覧と記録のI/O失敗を終了コード5とstderrで返す',async t=>{
 const {root,args}=await setup(t);await ops.openAsk(args);
 // 子プロセス内だけで標準fsに故障を注入する。実環境やPATHは変えない。
 for(const target of ['list','record']){
  const preload=join(root,`fault-${target}.mjs`);await fs.writeFile(preload,`import fs from 'node:fs/promises';import {syncBuiltinESMExports} from 'node:module';const name=${JSON.stringify(target==='list'?'readdir':'open')},original=fs[name];fs[name]=async function(path,...rest){if(${target==='list'?"String(path).endsWith('/ask')":"String(path).endsWith('.open.json')"})throw Object.assign(new Error('読み取り失敗'),{code:'EIO'});return original(path,...rest);};syncBuiltinESMExports();`);
  for(const command of ['pending','cleanup']){const result=await run(root,[command,'DEMO-101'],{session:'cos-session',nodeArgs:['--import',preload]});assert.equal(result.code,5,command+' '+target);assert.match(result.stderr,/読み取り失敗/);assert.equal(result.stdout,'');}
 }
});
test('J5 heartbeat書き込みは一時失敗から回復し、5回連続で終了する',async t=>{
 for(const permanent of [false,true])await t.test(String(permanent),async t=>{
  const {args,dir}=await setup(t);let attempts=0,loops=0;
  const backend={...syncFs,async rename(from,to){if(to===join(dir,'wait.json')){attempts++;if(permanent||attempts<3)throw error();}return syncFs.rename(from,to);}};
  const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1,signal:signal(t)},{fs:backend,processInfo:async()=>info,alive:()=>++loops<12});
  assert.equal(result.code,6);if(permanent){assert.equal(attempts,5);assert.match(result.reason,/5/);}else{assert.equal(attempts,3);assert.match(result.reason,/プロセスが終了/);}
 });
});
test('J5 後始末の失敗は成功・失敗の終了コードを変えずstderr一行に出す',async t=>{
 for(const answered of [true,false])await t.test(String(answered),async t=>{
  const {args,dir}=await setup(t);await ops.openAsk(args);if(answered)await ops.putAnswer({...args,actor:{role:'cos',session:'cos-session'},choice:1});
  const backend={...syncFs,async unlink(path,...rest){if(path===join(dir,'wait.json'))throw error();return syncFs.unlink(path,...rest);}};
  const messages=[];t.mock.method(console,'error',line=>messages.push(line));let loops=0;
  const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1,signal:signal(t)},{fs:backend,processInfo:async()=>info,alive:()=>++loops<3});
  assert.equal(result.code,answered?0:6);assert.equal(messages.length,1);assert.ok(!messages[0].includes('\n'));
 });
});
test('J7 読み取り途中で答えと受領が公開されても参照切れにしない',async t=>{
 const {root,dir,args}=await setup(t);await ops.openAsk(args);let injected=false;const order=[];
 mockFs(t,'lstat',async(original,path,...rest)=>{if(typeof path==='string'&&/^1\.(open|answer|ack|applied)\.json$/.test(path.split('/').at(-1))){order.push(path.split('/').at(-1));if(path===join(dir,'1.answer.json')&&!injected){injected=true;const snapshot=await original(path,...rest).catch(e=>{if(e.code==='ENOENT')return null;throw e;});await ops.putAnswer({...args,choice:1});await ops.ackAnswer(args);if(!snapshot)throw Object.assign(new Error('未作成'),{code:'ENOENT'});return snapshot;}}return original(path,...rest);});
 const records=await readAskRecords(root,args.id);assert.equal(records[0].error,null);assert.equal(order[0],'1.applied.json');
});
test('J8 適用済みと取り下げの問いの改変を要確認にしない',()=>{
 const original={column:'working',rule:'9',state:'作業中',reason:'作業',badges:[],needsCheck:null};
 for(const state of ['applied','withdrawn'])assert.equal(overlay(original,{asks:[{state,rewritten:true,answered:true}],state:{requests:[]},reports:{value:[],errors:[]},currentRequest:null,now}).needsCheck,null);
});
test('J9 --noteで始まる文字列を両方の形式で受け取る',async t=>{
 for(const noteArgs of [['--note','--choice'],['--note=--choice']]){const {root,args}=await setup(t);await ops.openAsk(args);const result=await run(root,['put','DEMO-101','1',...noteArgs]);assert.equal(result.code,0);assert.equal((await readAskRecords(root,args.id))[0].answer.note,'--choice');}
 const {root}=await setup(t);assert.equal((await run(root,['open','DEMO-101','1','--request','--bad'])).code,2);
});
test('J10 壊れたopenをopen_staleではなくrecord_errorにする',()=>{
 const result=answerability({enabled:true,row:{id:'DEMO-101',workspace:'wD1',ledgerStateRaw:'作業中'},state:{structureTrusted:true,workspace:'wD1',lead:{pane:'wD1:p1'}},herdr,lead:'lead-session',ask:{protocol:2,state:'error',open:null,error:'JSON破損'},now});assert.equal(result.code,'record_error');
});
test('別プロセス20本のput・ackで作成成功は各1本だけ',async t=>{
 const {root,args}=await setup(t);await ops.openAsk(args);
 for(const command of ['put','ack']){const results=await Promise.all(Array.from({length:20},()=>run(root,[command,'DEMO-101','1',...(command==='put'?['--choice','1']:[])])));assert.equal(results.filter(r=>r.code===0).length,1);assert.equal(results.filter(r=>r.code===3).length,19);}
 const record=(await readAskRecords(root,args.id))[0];assert.equal(record.error,null);assert.equal(record.ack.answerId,record.answer.answerId);
});
