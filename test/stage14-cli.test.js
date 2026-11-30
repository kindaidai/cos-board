import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fixtureDirectory,fakeHerdr} from './helpers.js';

test('起動時のPR設定をAPIに渡し、不正な項目は一度だけ通知する', {timeout:10000},async t=>{
 const f=await fixtureDirectory(t);
 const config=join(f.directory,'config.json');
 await writeFile(config,JSON.stringify({ticketBaseUrl:'https://tickets.example/',prRepos:{backend:'https://github.com/example/demo-backend/pull/',bad:'javascript:SECRET',other:'https://evil.example/SECRET'}}));
 const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--cos-root',f.root,'--herdr',fakeHerdr,'--skill-path',fileURLToPath(new URL('./fixtures/chief-of-staff.md',import.meta.url)),'--answers','off','--notify','none'],{env:{...f.env,COS_BOARD_CONFIG:config}});
 let stderr='';child.stderr.on('data',data=>{stderr+=data;});
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}});
 const url=await new Promise((resolve,reject)=>{
  let output='';child.stdout.on('data',data=>{output+=data;if(output.includes('\n'))resolve(output.split('\n')[0]);});
  child.once('error',reject);child.once('exit',code=>reject(Error(`起動失敗 ${code}: ${stderr}`)));
 });
 for(let i=0;i<2;i++){
  const board=await(await fetch(url+'/api/board')).json();
  const prs=board.columns.flatMap(c=>c.cards).flatMap(c=>c.prs??[]);
  assert.ok(prs.some(pr=>pr.url==='https://github.com/example/demo-backend/pull/5012'&&pr.label==='demo-backend#5012'));
 }
 assert.equal(stderr.trim().split('\n').length,1);
 assert.match(stderr,/PR設定/);assert.ok(!stderr.includes('SECRET'));
});
