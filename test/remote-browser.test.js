import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,chmod,symlink,unlink,mkdir,rm,stat} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';import {createHash} from 'node:crypto';
const api=await import('../src/io/remote-browser.js').catch(()=>null);
async function fixture(t){assert.ok(api,'remote-browser の実装が必要');const directory=await mkdtemp(join(tmpdir(),'remote-browser-'));t.after(()=>rm(directory,{recursive:true,force:true}));let time=0;const options={directory,port:4270,origin:'https://board.example.ts.net',cosRoot:join(directory,'cos'),now:()=>time,log:()=>{}};return {options,path:join(directory,'remote-browser-4270.json'),clock:v=>{time=v;},open:overrides=>api.createBrowserRegistry({...options,...overrides})};}
const name='__Host-cos-board-browser';
test('登録はハッシュだけを0600で保存し、再起動・期限・cookie重複を検査する',async t=>{
  const f=await fixture(t),registry=await f.open();const credential=await registry.register();assert.match(credential,/^[a-f0-9]{64}$/);const cookie=`${name}=${credential}`;
  const text=await readFile(f.path,'utf8'),data=JSON.parse(text);assert.equal(data.version,1);assert.equal(data.credentialHash,createHash('sha256').update(credential).digest('hex'));assert.equal(data.instance,createHash('sha256').update(f.options.cosRoot).digest('hex'));assert.equal(data.expiresAt,'1970-01-31T00:00:00.000Z');assert.ok(!text.includes(credential));assert.equal((await stat(f.path)).mode&0o777,0o600);
  assert.equal(registry.matches(cookie),true);assert.equal((await f.open()).matches(cookie),true);
  for(const input of [`${cookie}; ${cookie}`,`${name}=bad`,`${name}=${credential.toUpperCase()}`,`${name}=${'b'.repeat(64)}`])assert.equal(registry.matches(input),false);
  f.clock(30*86400000);assert.equal(registry.matches(cookie),false);
});
test('新しい登録で置換、revoke はメモリと保存を消す',async t=>{
  const f=await fixture(t),registry=await f.open(),first=await registry.register(),second=await registry.register();assert.equal(registry.matches(`${name}=${first}`),false);assert.equal(registry.matches(`${name}=${second}`),true);await registry.revoke();assert.equal(registry.matches(`${name}=${second}`),false);await assert.rejects(readFile(f.path),{code:'ENOENT'});await registry.revoke();
});
test('保存とrevokeが並行しても登録を復活させない',async t=>{
  const f=await fixture(t),registry=await f.open();const saving=registry.register(),revoking=registry.revoke();const credential=await saving;await revoking;assert.equal(registry.matches(`${name}=${credential}`),false);await assert.rejects(readFile(f.path),{code:'ENOENT'});assert.equal((await f.open()).matches(`${name}=${credential}`),false);
});
for(const variant of ['origin','root','permissions','symlink','version','oversize','directory'])test(`不正な保存は登録無し ${variant}`,async t=>{
  const f=await fixture(t),registry=await f.open(),credential=await registry.register(),logs=[];let extra={};
  if(variant==='origin')extra.origin='https://other.example.ts.net';if(variant==='root')extra.cosRoot=join(f.options.directory,'other');
  if(variant==='permissions')await chmod(f.path,0o644);
  if(variant==='symlink'){const text=await readFile(f.path);await unlink(f.path);await writeFile(f.path+'.target',text,{mode:0o600});await symlink(f.path+'.target',f.path);}
  if(variant==='version'){const data=JSON.parse(await readFile(f.path));data.version=2;await writeFile(f.path,JSON.stringify(data));}
  if(variant==='oversize')await writeFile(f.path,' '.repeat(4097));
  if(variant==='directory'){await unlink(f.path);await mkdir(f.path);}
  assert.equal((await f.open({...extra,log:s=>logs.push(s)})).matches(`${name}=${credential}`),false);assert.equal(logs.length,1);
});
test('既存の state directory が所有者以外にも開いていれば拒む',async t=>{
  const f=await fixture(t);await chmod(f.options.directory,0o755);
  await assert.rejects(()=>f.open());
  await assert.rejects(()=>api.ensureRemoteDirectory(f.options.directory));
  await chmod(f.options.directory,0o700);await api.ensureRemoteDirectory(f.options.directory);
});
test('登録の期限はミリ秒をまたいでも createdAt からちょうど 30 日で、再起動後も有効',async t=>{
  const f=await fixture(t);let time=1000;const now=()=>time++;
  const registry=await f.open({now});const credential=await registry.register();
  const data=JSON.parse(await readFile(f.path,'utf8'));
  assert.equal(Date.parse(data.expiresAt)-Date.parse(data.createdAt),30*86400000);
  const reopened=await f.open({now:()=>5000});assert.equal(reopened.matches(`${name}=${credential}`),true);
});
