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
