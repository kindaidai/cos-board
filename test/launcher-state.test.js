import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,chmod,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {setup} from './answer-helpers.js';
const run=promisify(execFile);
test('ランチャーは呼び出し元で相対state-dirを確定してからサーバへ渡す',async t=>{
 const {root}=await setup(t),commands=join(root,'commands'),capture=join(root,'captured');await mkdir(commands);
 // ps と lsof はsandboxで使えないので、外部コマンドの境界だけを代用する。
 const scripts={node:'if [ "$1" = "-e" ]; then echo "設定表示でnodeを呼んではいけない" >&2; exit 77; else printf "%s" "$COS_BOARD_STATE_DIR" > "$CAPTURE"; fi',curl:'if [ -f "$CAPTURE" ]; then echo \'{"refreshSeconds":1,"settings":{"answers":"on"}}\'; else exit 1; fi',ps:'exit 0',lsof:'echo 999999'};
 for(const [name,script] of Object.entries(scripts)){const path=join(commands,name);await writeFile(path,'#!/bin/bash\n'+script+'\n');await chmod(path,0o700);}
 const result=await run(resolve('bin/cos-board-up'),[],{cwd:root,env:{...process.env,PATH:commands+':'+process.env.PATH,COS_BOARD_STATE_DIR:'relative-state',CAPTURE:capture}});
 assert.match(result.stdout,/設定: answers=on/);assert.equal(await readFile(capture,'utf8'),join(await realpath(root),'relative-state'));
});
