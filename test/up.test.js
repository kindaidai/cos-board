import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile, chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureDirectory, fakeHerdr } from './helpers.js';

const up = fileURLToPath(new URL('../bin/cos-board-up', import.meta.url));
const skill = fileURLToPath(new URL('./fixtures/chief-of-staff.md', import.meta.url));

function run(args, env) {
  return new Promise(resolve => {
    execFile(up, args, {env, timeout:15000}, (error, stdout, stderr) => resolve({code:error ? error.code : 0, stdout, stderr}));
  });
}
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const {port} = server.address();
  server.close(); await once(server, 'close');
  return port;
}
async function setup(t) {
  const f = await fixtureDirectory(t);
  const stateDir = await mkdtemp(join(tmpdir(), 'cos-board-up-'));
  const port = await freePort();
  // volta のシムと同じく、本物の node を子プロセスとして起動する偽の node を PATH の先頭に置く
  const shim = join(stateDir, 'node');
  await writeFile(shim, `#!/bin/bash\n"${process.execPath}" "$@" &\nwait\n`);
  await chmod(shim, 0o755);
  const env = {...f.env, PATH:`${stateDir}:${process.env.PATH}`, COS_BOARD_PORT:String(port), COS_BOARD_STATE_DIR:stateDir};
  const args = ['--', '--cos-root', f.root, '--herdr', fakeHerdr, '--skill-path', skill];
  // pid ファイルを消す前に止める（先に消すと --stop が起動したボードを見つけられず、残る）
  t.after(async () => {await run(['--stop'], env); await rm(stateDir, {recursive:true, force:true});});
  return {env, args, port, stateDir};
}

test('裏で起動し、2 回目は二重に起動せず、--stop で止まる', {timeout:30000}, async t => {
  const s = await setup(t);
  const first = await run(s.args, s.env);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, new RegExp(`起動しました.*http://127\\.0\\.0\\.1:${s.port}`));
  const pid = (await readFile(join(s.stateDir, 'board.pid'), 'utf8')).trim();
  // volta のシム経由で起動すると子の node がポートを持つ。止める対象はポートを持つ方
  const listener = await new Promise(resolve => execFile('lsof', ['-nP', '-t', `-iTCP:${s.port}`, '-sTCP:LISTEN'], (_e, out) => resolve(out.trim())));
  assert.equal(pid, listener);
  const board = await (await fetch(`http://127.0.0.1:${s.port}/api/board`)).json();
  assert.equal(board.ledger.ok, true);

  const second = await run(s.args, s.env);
  assert.equal(second.code, 0, second.stderr);
  assert.match(second.stdout, /起動済み/);
  assert.equal((await readFile(join(s.stateDir, 'board.pid'), 'utf8')).trim(), pid);

  const stop = await run(['--stop'], s.env);
  assert.equal(stop.code, 0, stop.stderr);
  assert.match(stop.stdout, /止めました/);
  await assert.rejects(fetch(`http://127.0.0.1:${s.port}/api/board`));
});

test('ポートを別のものが使っていれば、理由とログの場所を出して失敗する', {timeout:30000}, async t => {
  const s = await setup(t);
  const other = createServer((_req, res) => res.end('other')).listen(s.port, '127.0.0.1');
  await once(other, 'listening');
  t.after(() => other.close());
  const result = await run(s.args, s.env);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /使用中/);
  assert.match(result.stderr, /board\.log/);
});

test('止めるボードが無ければ、その旨を出して正常終了する', {timeout:30000}, async t => {
  const s = await setup(t);
  const result = await run(['--stop'], s.env);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /動いていません/);
});

test('起動済みへの引数は反映せず--restartで渡した引数に切り替える', {timeout:30000}, async t => {
  const s=await setup(t);
  assert.equal((await run(s.args,s.env)).code,0);
  const pid=(await readFile(join(s.stateDir,'board.pid'),'utf8')).trim();
  const ignored=await run([...s.args,'--cos-root',join(s.stateDir,'missing')],s.env);
  assert.equal(ignored.code,0);
  assert.match(ignored.stdout,/起動済みです。引数は反映されていません（変えるには --restart）/);
  assert.equal((await readFile(join(s.stateDir,'board.pid'),'utf8')).trim(),pid);
  const restarted=await run(['--restart',...s.args,'--cos-root',join(s.stateDir,'missing')],s.env);
  assert.equal(restarted.code,0,restarted.stderr);assert.match(restarted.stdout,/再起動しました/);
  assert.notEqual((await readFile(join(s.stateDir,'board.pid'),'utf8')).trim(),pid);
  const board=await (await fetch(`http://127.0.0.1:${s.port}/api/board`)).json();
  assert.equal(board.ledger.ok,false);
});
test('--restartは停止中にも起動できる', {timeout:30000}, async t => {
  const s=await setup(t), r=await run(['--restart',...s.args],s.env);
  assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/再起動しました/);
});
test('別の起動元のボードは--restartでも--stopでも止めない', {timeout:30000}, async t => {
  const s=await setup(t);
  const other=createServer((_req,res)=>res.end('{"refreshSeconds":1}')).listen(s.port,'127.0.0.1');
  await once(other,'listening');t.after(()=>other.close());
  for(const mode of ['--stop','--restart']) {
    const r=await run([mode],s.env);assert.equal(r.code,1);assert.match(r.stderr,/この script で起動したものではありません/);
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/api/board`)).status,200);
  }
});
test('既存のログとpidも所有者だけが読める権限にする', {timeout:30000}, async t => {
  const s=await setup(t);
  for(const name of ['board.log','board.pid']) {await writeFile(join(s.stateDir,name),'');await chmod(join(s.stateDir,name),0o644);}
  assert.equal((await run(s.args,s.env)).code,0);
  const {stat}=await import('node:fs/promises');
  for(const name of ['board.log','board.pid']) assert.equal((await stat(join(s.stateDir,name))).mode & 0o777,0o600);
});

test('--stopは従来どおり後続引数を無視する', async t => {
  const s=await setup(t);
  const r=await run(['--stop','--unknown'],s.env);
  assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/動いていません/);
});

test('--restartでanswersを変更し設定を表示する', {timeout:30000}, async t=>{
 const s=await setup(t);assert.equal((await run(s.args,s.env)).code,0);
 const r=await run(['--restart',...s.args,'--answers','off'],s.env);assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/設定: answers=off/);
 const b=await(await fetch(`http://127.0.0.1:${s.port}/api/board`)).json();assert.equal(b.settings.answers,'off');
});
test('--openはトークンを引数に出さず一時HTMLを1回開いて消す', {timeout:30000}, async t=>{
 const s=await setup(t);const cmd=join(s.stateDir,'fake-open');
 await writeFile(cmd,'#!/bin/bash\nprintf "%s\\n" "$@" > "$COS_BOARD_STATE_DIR/open-args"\ncat "$1" > "$COS_BOARD_STATE_DIR/open-copy"\n');await chmod(cmd,0o700);
 const r=await run(['--open',...s.args],{...s.env,COS_BOARD_OPEN_CMD:cmd});assert.equal(r.code,0,r.stderr);
 const token=await readFile(join(s.stateDir,'token-'+s.port),'utf8'),args=await readFile(join(s.stateDir,'open-args'),'utf8');
 assert.equal(args.trim().split('\n').length,1);assert.ok(!args.includes(token));assert.ok(!(r.stdout+r.stderr).includes(token));assert.match(await readFile(join(s.stateDir,'open-copy'),'utf8'),new RegExp('#token='+token));
 await assert.rejects(readFile(args.trim()),{code:'ENOENT'});
});
test('--openはanswers offなら通常のURLを開く', {timeout:30000}, async t=>{
 const s=await setup(t);const cmd=join(s.stateDir,'fake-open');await writeFile(cmd,'#!/bin/bash\nprintf "%s" "$1" > "$COS_BOARD_STATE_DIR/open-args"\n');await chmod(cmd,0o700);
 const r=await run(['--open',...s.args,'--answers','off'],{...s.env,COS_BOARD_OPEN_CMD:cmd});assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/回答は無効/);assert.equal(await readFile(join(s.stateDir,'open-args'),'utf8'),`http://127.0.0.1:${s.port}`);
});
test('起動時に5MBを超すログを1世代だけ回す', {timeout:30000}, async t=>{
 const s=await setup(t);await writeFile(join(s.stateDir,'board.log'),'x'.repeat(5*1024*1024+1));await writeFile(join(s.stateDir,'board.log.1'),'old');
 const r=await run(s.args,s.env);assert.equal(r.code,0,r.stderr);assert.equal((await readFile(join(s.stateDir,'board.log.1'))).length,5*1024*1024+1);
 const {stat}=await import('node:fs/promises');assert.equal((await stat(join(s.stateDir,'board.log.1'))).mode&0o777,0o600);
});
