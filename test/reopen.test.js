import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,chmod,readFile,readdir,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {httpFixture,token,origin} from './one-tap-helpers.js';

async function fixture(t,script='exit 0',options={}) {
  const f=await httpFixture(t,{reopen:{cleanupDelay:30,commandTimeout:2000,...options.reopen},...options});
  const command=join(f.directory,'open');
  await writeFile(command,`#!/bin/sh\n${script}\n`);await chmod(command,0o700);
  // Environment is captured when a request starts, as for the CLI.
  const previous=process.env.COS_BOARD_OPEN_CMD;process.env.COS_BOARD_OPEN_CMD=command;
  t.after(()=>{if(previous===undefined)delete process.env.COS_BOARD_OPEN_CMD;else process.env.COS_BOARD_OPEN_CMD=previous;});
  return f;
}
async function waitFor(check){for(let i=0;i<100;i++){if(await check())return;await delay(10);}assert.fail('待機期限');}
const files=f=>readdir(f.directory).then(names=>names.filter(n=>/^open-\d+-/.test(n)));

test('reopen はトークンなし・古いトークンでも0600 HTMLだけをopenに渡し、成功後に削除する',async t=>{
  let now=0;const f=await fixture(t,'cp "$1" "$(dirname "$1")/copy"\nprintf "%s" "$1" > "$(dirname "$1")/path"',{now:()=>now});
  for(const supplied of ['', 'old']){
    const response=await f.post('/api/reopen',{}, {'X-CoS-Board-Token':supplied});
    assert.equal(response.status,202);assert.deepEqual(response.json(),{ok:true});
    const path=await readFile(join(f.directory,'path'),'utf8');assert.ok(!path.includes(token));
    assert.equal((await stat(path)).mode&0o777,0o600);
    assert.match(await readFile(join(f.directory,'copy'),'utf8'),new RegExp(`${f.url}/#token=${token}`));
    await waitFor(async()=>(await files(f)).length===0);now+=5000;
  }
  assert.ok(!JSON.stringify(f.logs).includes(token));
});

test('reopen は不正なヘッダー・本文・Host・転送ヘッダーではopenを呼ばない',async t=>{
  const f=await fixture(t,'touch "$(dirname "$1")/called"');
  const cases=[
    [{Origin:''},{},403],[{Origin:'http://evil.example'},{},403],
    [{Origin:f.url.replace(/:\d+$/,':1')},{},403],
    [{'Sec-Fetch-Site':'cross-site'},{},403],[{'Sec-Fetch-Site':'same-site'},{},403],
    [{'Content-Type':'text/plain'},{},400],[{},'no-json',400],[{},null,400],[{},[],400],[{},{url:'https://evil.example'},400],[{},' '.repeat(257),400],
    [{Host:'evil.example'},{},403],[{'X-Forwarded-Host':'localhost'},{},403],[{Forwarded:'for=127.0.0.1'},{},403],[{'Tailscale-User-Login':'example'},{},403],
  ];
  for(const [headers,body,status] of cases)assert.equal((await f.post('/api/reopen',body,headers)).status,status,JSON.stringify(headers)+JSON.stringify(body));
  assert.equal((await f.send('/api/reopen')).status,404);
  assert.equal((await readdir(f.directory)).includes('called'),false);
});

test('reopen は回答無効・tokenなしを404、登録前後のremoteを403で拒否する',async t=>{
  for(const answers of [{enabled:false},{token:null}]){const f=await fixture(t,'exit 0',{answers});assert.equal((await f.post('/api/reopen',{})).status,404);}
  const f=await fixture(t,'exit 0',{remote:{origin,logins:['example'],mode:'operate'}});
  for(const headers of [{},{Cookie:await f.pair()}]){const r=await f.post('/api/reopen',{},headers,true);assert.equal(r.status,403);assert.equal(r.json().code,'remote_forbidden');}
});

test('reopen は実行中409・開始から5秒未満429で、5秒後に再実行できる',async t=>{
  let now=0;const f=await fixture(t,'sleep 0.05',{now:()=>now});
  const pending=f.post('/api/reopen',{});await waitFor(async()=>(await files(f)).length===1);
  assert.equal((await f.post('/api/reopen',{})).status,409);
  assert.equal((await pending).status,202);
  for(const n of [0,4999]){now=n;const r=await f.post('/api/reopen',{});assert.equal(r.status,429);assert.ok(r.json().error);}
  now=5000;assert.equal((await f.post('/api/reopen',{})).status,202);
});

for(const script of ['echo secret >&2; exit 1','sleep 10'])test(`reopen は${script.includes('sleep')?'ハング':'open失敗'}を502にし秘密を伏せてHTMLを削除する`,async t=>{
  const f=await fixture(t,script);const response=await f.post('/api/reopen',{});
  assert.equal(response.status,502);assert.deepEqual(response.json(),{error:'ブラウザを開けませんでした'});
  assert.equal((await files(f)).length,0);assert.ok(!JSON.stringify(f.logs).includes('secret'));
  assert.equal((await f.post('/api/reopen',{})).status,429);
});

test('reopen はサーバー終了で成功後の一時HTMLも削除する',async t=>{
  const f=await fixture(t,'exit 0',{reopen:{cleanupDelay:10000,commandTimeout:100}});
  assert.equal((await f.post('/api/reopen',{})).status,202);assert.equal((await files(f)).length,1);
  await new Promise(resolve=>f.server.close(resolve));await waitFor(async()=>(await files(f)).length===0);
});

test('reopen は削除失敗を固定文で通知し、次の開始で古い残骸だけを掃除する',async t=>{
  const {utimes}=await import('node:fs/promises');
  let now=0;const f=await fixture(t,'rm "$1"; mkdir "$1"',{now:()=>now});
  const r=await f.post('/api/reopen',{});assert.equal(r.status,202);
  await waitFor(()=>Promise.resolve(f.logs.length>0));assert.deepEqual(f.logs,['一時HTMLを削除できませんでした']);
  const old=join(f.directory,`open-${f.server.address().port}-abcd.html`),recent=join(f.directory,`open-${f.server.address().port}-def0.html`),other=join(f.directory,'notes.html');
  for(const name of [old,recent,other])await writeFile(name,'test');await utimes(old,new Date(0),new Date(0));
  now=5000;
  assert.equal((await f.post('/api/reopen',{})).status,202);
  await assert.rejects(stat(old),{code:'ENOENT'});assert.ok(await stat(recent));assert.ok(await stat(other));
});

test('reopen は安全でない状態ディレクトリを拒否する',async t=>{
  const {symlink}=await import('node:fs/promises');
  const f=await fixture(t);const linked=join(f.directory,'linked');await symlink(f.directory,linked);
  const unsafe=await httpFixture(t,{stateDir:linked});
  const r=await unsafe.post('/api/reopen',{});assert.equal(r.status,502);assert.equal((await files(f)).length,0);
});

test('reopen はopen実行中のサーバー終了を待たずに中断する',async t=>{
  const f=await fixture(t,'exec sleep 10',{reopen:{commandTimeout:10000,cleanupDelay:30}});
  const pending=f.post('/api/reopen',{});await waitFor(async()=>(await files(f)).length===1);
  const closed=new Promise(resolve=>f.server.close(resolve));
  const result=await Promise.race([pending,delay(1000).then(()=>null)]);
  assert.ok(result,'close時にopenを中断する');assert.equal(result.status,502);await closed;
  assert.equal((await files(f)).length,0);
});

test('reopen のタイムアウトはSIGTERMを無視するopenも停止する',async t=>{
  const f=await fixture(t,'exit 0',{reopen:{commandTimeout:1000,cleanupDelay:30}});
  const command=process.env.COS_BOARD_OPEN_CMD;
  await writeFile(command,`#!${process.execPath}\nprocess.on('SIGTERM',()=>{});setTimeout(()=>process.exit(0),2500);setInterval(()=>{},100);`);
  const started=Date.now(),r=await f.post('/api/reopen',{});
  assert.equal(r.status,502);assert.ok(Date.now()-started<1800,'期限で強制終了する');
  assert.equal((await files(f)).length,0);
});

test('reopen の古い一時HTML掃除は削除失敗を通知する',async t=>{
  const {utimes}=await import('node:fs/promises');
  const {cleanOpenFiles}=await import('../src/io/open-board.js');
  const f=await fixture(t),old=join(f.directory,`open-${f.server.address().port}-abcd.html`);
  await writeFile(old,token);await utimes(old,new Date(0),new Date(0));
  await chmod(f.directory,0o500);let errors=0;
  try {
    await cleanOpenFiles(f.directory,f.server.address().port,()=>{errors++;});
    assert.equal(errors,1);
  } finally {await chmod(f.directory,0o700);}
});
