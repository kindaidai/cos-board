import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fixtureDirectory } from './helpers.js';

const monitor = await import('../src/io/skill-monitor.js').catch(() => null);
async function setup(t) {
  assert.ok(monitor, 'SKILL監視が未実装');
  const f = await fixtureDirectory(t);
  const path = join(f.directory, 'SKILL.md');
  await copyFile(new URL('./fixtures/chief-of-staff.md', import.meta.url), path);
  return {path, check:monitor.createSkillMonitor({path})};
}
test('SKILLは未変更なら結果を再利用し、本文変更と復旧を次の確認で検出する', async t => {
  const {path, check} = await setup(t);
  const original = await readFile(path, 'utf8');
  const first = await check(); assert.equal(first.ok, true);
  assert.equal(await check(), first);
  await writeFile(path, original.replace('全件の同期', '全件の変更'));
  assert.equal((await check()).ok, false);
  await writeFile(path, original);
  assert.equal((await check()).ok, true);
  assert.equal(await readFile(path, 'utf8'), original);
});
test('SKILLの欠落・節欠落・symlinkは失敗として返す', async t => {
  const {path, check} = await setup(t);
  await rm(path); assert.equal((await check()).ok, false);
  await writeFile(path, '# 節なし'); assert.equal((await check()).ok, false);
  await rm(path); await symlink(new URL('./fixtures/chief-of-staff.md', import.meta.url), path);
  assert.equal((await check()).ok, false);
});

test('変更はchangedと対象節を返し、1-1以降だけの変更は正常のまま',async t=>{
  const {path,check}=await setup(t), original=await readFile(path,'utf8');
  assert.deepEqual(await check(),{ok:true});
  await writeFile(path,original.replace('### 1-1.', '### 1-1. 変更').replace('### 1-2.','### 1-2. 変更'));
  assert.deepEqual(await check(),{ok:true});
  await writeFile(path,original.replace('全件の同期','全件の変更'));
  assert.deepEqual(await check(),{ok:false,kind:'changed',section:'1. 同期する'});
});
test('欠落・節欠落・symlink・ディレクトリの読み取り失敗を区別する',async t=>{
  const {path,check}=await setup(t);
  await rm(path);assert.deepEqual(await check(),{ok:false,kind:'unreadable',reason:'ファイルが無い'});
  await writeFile(path,'# 節なし');assert.deepEqual(await check(),{ok:false,kind:'unreadable',reason:'節が無い'});
  await rm(path);await symlink(new URL('./fixtures/chief-of-staff.md',import.meta.url),path);
  assert.deepEqual(await check(),{ok:false,kind:'unreadable',reason:'通常のファイルでない'});
  await rm(path);const {mkdir}=await import('node:fs/promises');await mkdir(path);
  assert.deepEqual(await check(),{ok:false,kind:'unreadable',reason:'通常のファイルでない'});
});
test('statとopenのエラーは本文や絶対パスを出さず、失敗後に再試行できる',async t=>{
  const fs=(await import('node:fs/promises')).default;
  const {syncBuiltinESMExports}=await import('node:module');
  const {path,check}=await setup(t);
  t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
  for(const operation of ['lstat','open']) {
    const original=fs[operation];let fail=true;
    t.mock.method(fs,operation,async (...args)=>{
      if(args[0]===path && fail)throw Object.assign(new Error('/private/秘密/SKILL.md: 秘密の理由'),{code:'EACCES'});
      return original(...args);
    });
    syncBuiltinESMExports();
    // 各I/O境界の一度目は失敗し、二度目は実際のfixtureを読む。
    const fresh=monitor.createSkillMonitor({path});
    assert.deepEqual(await fresh(),{ok:false,kind:'unreadable',reason:'読み取りエラー'});
    fail=false;assert.deepEqual(await fresh(),{ok:true});
    t.mock.restoreAll();syncBuiltinESMExports();
  }
  assert.deepEqual(await check(),{ok:true});
});
