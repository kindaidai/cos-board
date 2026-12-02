import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,symlink,mkdir} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';
const api=await import('../src/io/remote-config.js').catch(()=>null);
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'remote-config-'));t.after(()=>rm(dir,{recursive:true,force:true}));return {dir,path:join(dir,'config.json'),env:{COS_BOARD_CONFIG:join(dir,'config.json'),COS_BOARD_STATE_DIR:join(dir,'state')}};}
const valid={origin:'https://board.example.ts.net/',logins:['USER@EXAMPLE.COM']};
test('ticketBaseUrl が不正でも remote を独立に読み正規化する',async t=>{
  assert.ok(api,'remote-config の実装が必要');const f=await fixture(t);await writeFile(f.path,JSON.stringify({ticketBaseUrl:'bad',remote:valid}));
  assert.deepEqual(await api.readRemoteConfig({env:f.env}),{origin:'https://board.example.ts.net',logins:['user@example.com'],mode:'view'});
});
for(const remote of [null,[],{},...['http://board.example.ts.net','https://localhost','https://127.0.0.1','https://[::1]','https://board.example.ts.net/a','https://board.example.ts.net/?a','https://u@board.example.ts.net','https://board.example.ts.net/#a'].map(origin=>({...valid,origin})),...[[],Array(9).fill('a'),[''],['a b'],['a,b'],['a\x00'],['a'.repeat(255)],[1]].map(logins=>({...valid,logins})),{...valid,mode:'pane-send'}])test(`不正な remote 全体を無効にする ${JSON.stringify(remote)}`,async t=>{
  assert.ok(api);const f=await fixture(t),logs=[];await writeFile(f.path,JSON.stringify({remote}));assert.equal(await api.readRemoteConfig({env:f.env,log:s=>logs.push(s)}),null);assert.deepEqual(logs,['リモート設定: 形式が不正です']);
});
test('設定無しは黙って無効、安全でない状態ディレクトリは理由を一行出す',async t=>{
  assert.ok(api);const f=await fixture(t),logs=[];const read=()=>api.readRemoteConfig({env:f.env,log:s=>logs.push(s)});
  assert.equal(await read(),null);await writeFile(f.path,'{}');assert.equal(await read(),null);assert.deepEqual(logs,[]);
  await mkdir(join(f.dir,'target'));await symlink(join(f.dir,'target'),f.env.COS_BOARD_STATE_DIR);await writeFile(f.path,JSON.stringify({remote:valid}));assert.equal(await read(),null);assert.equal(logs.length,1);assert.match(logs[0],/state-dir/);
});
