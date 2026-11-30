import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,chmod} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {setup} from './answer-helpers.js';
const run=promisify(execFile);
test('起動メッセージに取得した通知設定を表示する',async t=>{
 const {root}=await setup(t),commands=join(root,'commands'),capture=join(root,'capture');await mkdir(commands);
 const scripts={node:'printf ready > "$CAPTURE"',curl:'if [ -f "$CAPTURE" ]; then echo \'{"refreshSeconds":1,"settings":{"answers":"on","notify":"herdr-silent","notifyPermission":"off"}}\'; else exit 1; fi',ps:'exit 0',lsof:'echo 999999'};
 for(const [name,script] of Object.entries(scripts)){const path=join(commands,name);await writeFile(path,'#!/bin/bash\n'+script+'\n');await chmod(path,0o700);}
 const result=await run(resolve('bin/cos-board-up'),[],{cwd:root,env:{...process.env,PATH:commands+':'+process.env.PATH,COS_BOARD_STATE_DIR:join(root,'state'),CAPTURE:capture}});
 assert.match(result.stdout,/設定: answers=on notify=herdr-silent notifyPermission=off/);
});
