import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { fixtureDirectory, fakeHerdr } from './helpers.js';
const cli = await import('../src/io/options.js').catch(() => null);
test('起動引数の既定値・port 0・不正値を検査する', () => {
  assert.ok(cli, 'options が未実装');
  assert.deepEqual(cli.parseOptions([], '/home/test'),{port:4270,cosRoot:'/home/test/develop/.cos',herdrPath:'herdr',skillPath:'/home/test/.claude/skills/chief-of-staff/SKILL.md',terminalApp:undefined,answers:'on',notify:'herdr',notifyPermission:'on'});
  assert.equal(cli.parseOptions(['--terminal-app','com.example.term']).terminalApp,'com.example.term');
  assert.equal(cli.parseOptions(['--skill-path','~/custom/SKILL.md'], '/home/test').skillPath, '/home/test/custom/SKILL.md');
  assert.equal(cli.parseOptions(['--port','0','--cos-root','/tmp/fixture','--herdr','/tmp/fake']).port,0);
  for (const args of [['--port','-1'],['--port','65536'],['--port','1e3'],['--port'],['--unknown','1']]) assert.throws(()=>cli.parseOptions(args));
});

async function startFixture(t, extra = [], prepare) {
  const f = await fixtureDirectory(t);
  await prepare?.(f);
  const child = spawn(process.execPath, ['bin/cos-board.js', '--port', '0', '--cos-root', f.root, '--herdr', fakeHerdr, '--skill-path', fileURLToPath(new URL('./fixtures/chief-of-staff.md', import.meta.url)), ...extra], {env:f.env});
  let stderr = '';
  child.stderr.on('data', data => {stderr += data;});
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill(); await once(child, 'exit');
    }
  });
  const url = await new Promise((resolve, reject) => {
    // stdoutのチャンク境界は行境界とは限らないので、URLの1行目を待つ。
    let output = '';
    const onData = data => {
      output += data;
      const end = output.indexOf('\n');
      if (end < 0) return;
      child.stdout.off('data', onData);
      resolve(output.slice(0, end).trim());
    };
    child.stdout.on('data', onData);
    child.once('exit', code => reject(new Error(`起動失敗 ${code}: ${stderr}`)));
  });
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  return {...f, child, url};
}

test('CLI は手動設定した名前のうち問いに出た分だけを返す',async t=>{
  const f=await startFixture(t,[],async ({directory,root,env})=>{
    env.COS_BOARD_CONFIG=join(directory,'config.json');
    await writeFile(env.COS_BOARD_CONFIG,JSON.stringify({slackNames:{names:{S1:'team-a',S2:'team-b'}}}));
    const ask=join(root,'tasks','DEMO-101','ask');
    await mkdir(ask);
    await writeFile(join(ask,'1.md'),'# ask/1 確認\n## 問い\n<!subteam^S1> 宛てですか\n');
  });
  const response=await fetch(f.url+'/api/board');
  assert.deepEqual((await response.json()).slackNames,{S1:'team-a'});
});

test('CLIはフィクスチャで起動し、不正なURLでもプロセスが落ちない', {timeout:5000}, async t => {
  const f = await startFixture(t);
  const status = await new Promise((resolve, reject) => {
    const req = request(f.url, {path:'http://['}, res => {res.resume(); resolve(res.statusCode);});
    req.on('error', reject); req.end();
  });
  assert.equal(status, 400);
  const response = await fetch(`${f.url}/api/board`);
  assert.equal(response.status, 200);
  const board = await response.json();
  assert.equal(board.ledger.ok, true);
  assert.equal(board.herdr.ok, true);
  assert.deepEqual(board.alerts, []);
});
test('CLIのskill-pathで指定した読めないSKILLは200の警告として返す', {timeout:5000}, async t => {
  const f = await startFixture(t, ['--skill-path', '/nonexistent/SKILL.md']);
  const response = await fetch(`${f.url}/api/board`);
  assert.equal(response.status, 200);
  const board = await response.json();
  assert.equal(board.alerts.length, 1);
  assert.equal(board.alerts[0].message, 'CoS のスキルを読めません（ファイルが無い）');
});

test('CLIは使用中のポートで理由をstderrに出して終了コード1を返す', {timeout:5000}, async t => {
  const f = await startFixture(t);
  const other = spawn(process.execPath, ['bin/cos-board.js', '--port', new URL(f.url).port, '--cos-root', f.root, '--herdr', fakeHerdr, '--skill-path', fileURLToPath(new URL('./fixtures/chief-of-staff.md', import.meta.url))], {env:f.env});
  let stderr = '', stdout = '';
  other.stderr.on('data', data => {stderr += data;});
  other.stdout.on('data', data => {stdout += data;});
  const [code] = await once(other, 'exit');
  assert.equal(code, 1);
  assert.match(stderr, /使用中/);
  assert.equal(stdout, '');
});

test('空白と日本語を含む配置先から画面のファイルを読める', async t => {
  const f = await fixtureDirectory(t);
  const copy = join(f.directory, '配置 先');
  await mkdir(copy);
  await Promise.all(['src','public'].map(name => cp(new URL(`../${name}`, import.meta.url), join(copy,name), {recursive:true})));
  const {readAssets} = await import(pathToFileURL(join(copy,'src/io/read-sources.js')));
  const assets = await readAssets();
  assert.match(assets['/'].body, /<!doctype html>/i);
  assert.match(assets['/poller.js'].body, /createPoller/);
});

test('同じportへの起動失敗で稼働中のトークンを書き換えない', {timeout:5000}, async t=>{
 const {readFile}=await import('node:fs/promises');const f=await startFixture(t);const path=join(f.env.COS_BOARD_STATE_DIR,'token-'+new URL(f.url).port);const before=await readFile(path,'utf8');
 const child=spawn(process.execPath,['bin/cos-board.js','--port',new URL(f.url).port,'--cos-root',f.root,'--herdr',fakeHerdr,'--skill-path',fileURLToPath(new URL('./fixtures/chief-of-staff.md',import.meta.url))],{env:f.env});child.stdout.resume();child.stderr.resume();const [code]=await once(child,'exit');assert.equal(code,1);assert.equal(await readFile(path,'utf8'),before);
 const b=await(await fetch(f.url+'/api/board',{headers:{'X-CoS-Board-Token':before}})).json();assert.equal(b.canWrite,true);
});
