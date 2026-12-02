import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../src/server/app.js';
test('安全でない状態ディレクトリではremoteを無効にしstderrへ一度だけ出す',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'remote-init-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const stateDir=join(directory,'file');await writeFile(stateDir,'');
  const errors=[],logs=[];t.mock.method(console,'error',message=>errors.push(message));
  const server=createApp({stateDir,remote:{origin:'https://board.example.ts.net',logins:['user@example.com']},log:message=>logs.push(message)});
  await server.initializeRemote(4270);await server.initializeRemote(4270);
  assert.deepEqual(errors,['リモート設定: state-dir を安全に使用できません']);assert.deepEqual(logs,[]);
});
