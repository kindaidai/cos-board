import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {once} from 'node:events';import {writeFile,readFile,mkdir} from 'node:fs/promises';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
import {fixtureDirectory,fakeHerdr} from './helpers.js';import {waitUntil} from './answer-helpers.js';
async function run(args,env){const child=spawn(process.execPath,args,{env});let stdout='',stderr='';child.stdout.on('data',d=>{stdout+=d;});child.stderr.on('data',d=>{stderr+=d;});const [code]=await once(child,'exit');return {code,stdout,stderr};}
test('remote 有効なら answers off でも token と管理 CLI が使える',async t=>{
  const f=await fixtureDirectory(t),config=join(f.directory,'config.json');await writeFile(config,JSON.stringify({ticketBaseUrl:'bad',remote:{origin:'https://board.example.ts.net',logins:['user@example.com']}}));
  const env={...f.env,COS_BOARD_CONFIG:config};const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--answers','off','--notify','none','--cos-root',f.root,'--herdr',fakeHerdr,'--skill-path',fileURLToPath(new URL('./fixtures/chief-of-staff.md',import.meta.url))],{env});let stdout='',stderr='';child.stdout.on('data',d=>{stdout+=d;});child.stderr.on('data',d=>{stderr+=d;});const exit=once(child,'exit');t.after(async()=>{if(child.exitCode===null)child.kill();await exit;});
  const url=await waitUntil(()=>stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]|| (child.exitCode!==null?assert.fail(stderr):null));const port=new URL(url).port;
  const value=await readFile(join(env.COS_BOARD_STATE_DIR,'token-'+port),'utf8');assert.match(value,/^[a-f0-9]{64}$/);
  const board=await(await fetch(url+'/api/board')).json();assert.equal(board.settings.answers,'off');assert.equal(board.canWrite,false);
  const result=await run(['bin/cos-board-pair.js'],{...env,COS_BOARD_PORT:port});assert.equal(result.code,0,result.stderr);assert.match(result.stdout,/https:\/\/board.example.ts.net/);assert.match(result.stdout,/[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}/);assert.match(result.stdout,/\d{4}-\d\d-\d\dT/);assert.ok(!result.stdout.includes(value));
  const revoke=await run(['bin/cos-board-pair.js','--revoke'],{...env,COS_BOARD_PORT:port});assert.equal(revoke.code,0,revoke.stderr);
  await mkdir(join(env.COS_BOARD_STATE_DIR,`remote-browser-${port}.json`));
  const failedRevoke=await run(['bin/cos-board-pair.js','--revoke'],{...env,COS_BOARD_PORT:port});
  assert.equal(failedRevoke.code,1);assert.match(failedRevoke.stderr,/保存ファイル remote-browser-<port>\.json（状態ディレクトリ）を手で消してください。消さないと再起動で登録が戻ります/);
  const asset=await fetch(url+'/pair.js');assert.equal(asset.status,200);assert.match(await asset.text(),/export/);
  child.kill();await exit;const stopped=await run(['bin/cos-board-pair.js'],{...env,COS_BOARD_PORT:port});assert.equal(stopped.code,1);assert.match(stopped.stderr,/ボード|接続/);
});
test('remote 無効の管理 CLI は理由を出して1で終了する',async t=>{
  const f=await fixtureDirectory(t),config=join(f.directory,'config.json');await writeFile(config,'{}');const result=await run(['bin/cos-board-pair.js'],{...f.env,COS_BOARD_CONFIG:config});assert.equal(result.code,1);assert.match(result.stderr,/リモート.*無効/);
});
