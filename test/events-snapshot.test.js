import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {join} from 'node:path';
import {setup} from './answer-helpers.js';
import {readSnapshot} from '../src/watch/read-snapshot.js';
import {createRecordCache} from '../src/answer/store.js';
import {openAsk,putAnswer,ackAnswer,markApplied} from '../src/answer/operations.js';
test('解決済み記録は変更されない限り再読せず、台帳と一覧だけから全タスクを読む',async t=>{
 const f=await setup(t);await fs.writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | wD1 |\n');await fs.writeFile(join(f.dir,'../brief.md'),'');await openAsk(f.args);await putAnswer({...f.args,choice:1});await ackAnswer(f.args);await markApplied(f.args);
 const herdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:{[kind==='agent'?'agents':'workspaces']:[]}})})},recordCache=createRecordCache();
 const first=await readSnapshot({cosRoot:f.root,herdr,recordCache});assert.equal(first.tasks['DEMO-101'].asks[0].state,'applied');assert.equal(recordCache.size,1);
 let recordReads=0;const original=fs.open;t.mock.method(fs,'open',(...args)=>{if(/\.(open|answer|ack|applied)\.json$/.test(String(args[0])))recordReads++;return original(...args);});syncBuiltinESMExports();t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
 await readSnapshot({cosRoot:f.root,herdr,recordCache});assert.equal(recordReads,0);
});
test('崩れた台帳の行を残して読めたタスクを見張り、一覧の部分失敗を分ける',async t=>{
 const f=await setup(t);await fs.writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | workspace |\n| --- | --- | --- |\n| DEMO-101 | 作業中 | wD1 |\n| broken |\n');
 const s=await readSnapshot({cosRoot:f.root,herdr:{list:async kind=>({ok:true,stdout:JSON.stringify({result:{[kind==='agent'?'agents':'workspaces']:[{}]}})})}});assert.equal(s.ledger.ok,true);assert.ok(s.ledger.errors.length);assert.ok(s.ledger.mtime);assert.equal(s.rows[0].id,'DEMO-101');assert.equal(s.herdr.workspacesPartial,true);assert.equal(s.herdr.agentsPartial,true);
 const {items}=await import('../src/watch/items.js'),result=items(s,Date.now());assert.ok(result.some(i=>i.kind==='ledger-error'&&i.key===`ledger-error:-:5:${s.ledger.mtime}`));assert.ok(result.some(i=>i.kind==='ask'));assert.equal(result.some(i=>i.kind==='closed'),false);
});

import {line,record} from './slack-fixture.js';
test('feed が無ければ空、本人・グループ宛てだけ急ぎ',async t=>{
 const {root}=await setup(t);
 await fs.writeFile(join(root,'ledger.md'),'## 進行中\n| ID | 状態 | workspace |\n| --- | --- | --- |\n| DEMO-101 | 作業中 | wD1 |\n');
 const read=()=>readSnapshot({cosRoot:root,herdr:{list:async()=>({ok:false})}});
 assert.deepEqual((await read()).slackUrgent,new Set());
 const dir=join(root,'slack/feed');await fs.mkdir(dir,{recursive:true});
 for(const needs of ['me','group','other','fyi']){
  await fs.writeFile(join(dir,'2026-12-01.jsonl'),line({needs})+'\n');
  assert.deepEqual([...(await read()).slackUrgent],['me','group'].includes(needs)?[record().id]:[]);
 }
});
