import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,chmod,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {setup} from './answer-helpers.js';
const run=promisify(execFile);
test('--openのヘルパーは0600 HTMLを渡し5秒後に消す。秘密を出力しない',async t=>{
 const {root}=await setup(t);const token='c'.repeat(64);const cmd=join(root,'open');
 await writeFile(cmd,'#!/bin/bash\nprintf "%s" "$1" > "$COS_BOARD_STATE_DIR/path"\ncp "$1" "$COS_BOARD_STATE_DIR/copy"\nstat -f %Lp "$1" > "$COS_BOARD_STATE_DIR/mode"\n');await chmod(cmd,0o700);
 const server=createServer((req,res)=>res.end(JSON.stringify({settings:{answers:'on'},canWrite:req.headers['x-cos-board-token']===token})));server.listen(0,'127.0.0.1');await once(server,'listening');await writeFile(join(root,'token-'+server.address().port),token,{mode:0o600});t.after(()=>new Promise(r=>server.close(r)));
 const url=`http://127.0.0.1:${server.address().port}`,before=Date.now();const result=await run(process.execPath,['bin/cos-board-open.js',root,url],{env:{...process.env,COS_BOARD_STATE_DIR:root,COS_BOARD_OPEN_CMD:cmd}});
 assert.ok(Date.now()-before>=5000);const path=await readFile(join(root,'path'),'utf8');assert.ok(!path.includes(token));assert.match(await readFile(join(root,'copy'),'utf8'),new RegExp('#token='+token));assert.equal((await readFile(join(root,'mode'),'utf8')).trim(),'600');await assert.rejects(stat(path),{code:'ENOENT'});assert.ok(!(result.stdout+result.stderr).includes(token));
});
test('--openのヘルパーはoffのとき残ったtokenを使わず普通のURLを渡す',async t=>{
 const {root}=await setup(t);const token='d'.repeat(64);const cmd=join(root,'open');await writeFile(cmd,'#!/bin/bash\nprintf "%s" "$1" > "$COS_BOARD_STATE_DIR/path"\n');await chmod(cmd,0o700);
 const server=createServer((_req,res)=>res.end(JSON.stringify({settings:{answers:'off'}})));server.listen(0,'127.0.0.1');await once(server,'listening');await writeFile(join(root,'token-'+server.address().port),token,{mode:0o600});t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}`;
 const r=await run(process.execPath,['bin/cos-board-open.js',root,url],{env:{...process.env,COS_BOARD_STATE_DIR:root,COS_BOARD_OPEN_CMD:cmd}});assert.equal(await readFile(join(root,'path'),'utf8'),url);assert.match(r.stdout,/回答は無効/);
});

for(const signal of ['SIGINT','SIGTERM'])test(`--openは${signal}でも一時HTMLを消す`,async t=>{
 const {spawn}=await import('node:child_process');const {waitUntil}=await import('./answer-helpers.js');const {root}=await setup(t),token='a'.repeat(64),cmd=join(root,'open');await writeFile(cmd,'#!/bin/bash\nprintf "%s" "$1" > "$COS_BOARD_STATE_DIR/path"\n');await chmod(cmd,0o700);
 const server=createServer((req,res)=>res.end(JSON.stringify({settings:{answers:'on'},canWrite:req.headers['x-cos-board-token']===token})));server.listen(0,'127.0.0.1');await once(server,'listening');await writeFile(join(root,'token-'+server.address().port),token,{mode:0o600});t.after(()=>new Promise(r=>server.close(r)));
 const child=spawn(process.execPath,['bin/cos-board-open.js',root,`http://127.0.0.1:${server.address().port}`],{env:{...process.env,COS_BOARD_STATE_DIR:root,COS_BOARD_OPEN_CMD:cmd},stdio:'ignore'});const closed=once(child,'close');t.after(async()=>{child.kill();await closed;});const path=await waitUntil(()=>readFile(join(root,'path'),'utf8'));child.kill(signal);await closed;await assert.rejects(stat(path),{code:'ENOENT'});
});
test('--openは起動時に1分より古い一時HTMLだけを消す',async t=>{
 const {utimes}=await import('node:fs/promises');const {root}=await setup(t),other=join(root,'notes.html'),cmd=join(root,'open');await writeFile(other,'test');await writeFile(cmd,'#!/bin/bash\nexit 0\n');await chmod(cmd,0o700);
 const server=createServer((_req,res)=>res.end(JSON.stringify({settings:{answers:'off'}})));server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const old=join(root,`open-${server.address().port}-1111.html`),recent=join(root,`open-${server.address().port}-2222.html`);for(const path of [old,recent])await writeFile(path,'test');await utimes(old,new Date(0),new Date(0));
 await run(process.execPath,['bin/cos-board-open.js',root,`http://127.0.0.1:${server.address().port}`],{env:{...process.env,COS_BOARD_OPEN_CMD:cmd}});await assert.rejects(stat(old),{code:'ENOENT'});assert.ok(await stat(recent));assert.ok(await stat(other));
});
test('--openは稼働中のボードと違うtokenをHTMLへ渡さない',async t=>{
 const {root}=await setup(t),token='a'.repeat(64),cmd=join(root,'open');await writeFile(cmd,'#!/bin/bash\nprintf called > "$COS_BOARD_STATE_DIR/called"\n');await chmod(cmd,0o700);
 const server=createServer((_req,res)=>res.end(JSON.stringify({settings:{answers:'on'},canWrite:false})));server.listen(0,'127.0.0.1');await once(server,'listening');await writeFile(join(root,'token-'+server.address().port),token,{mode:0o600});t.after(()=>new Promise(r=>server.close(r)));
 await assert.rejects(run(process.execPath,['bin/cos-board-open.js',root,`http://127.0.0.1:${server.address().port}`],{env:{...process.env,COS_BOARD_STATE_DIR:root,COS_BOARD_OPEN_CMD:cmd}}));await assert.rejects(stat(join(root,'called')),{code:'ENOENT'});
});
