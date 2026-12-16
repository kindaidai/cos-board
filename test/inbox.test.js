import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,readdir,rm,stat,symlink,writeFile,mkdir} from 'node:fs/promises';
import {basename,join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fakeHerdr} from './helpers.js';
import {putInbox} from '../src/io/inbox.js';

const body='- 種類: pr-created\n- 題: 日本側の更新\n- 日本側: 秘密\n';
async function setup(t){
  const dir=await mkdtemp(join(tmpdir(),'cos-inbox-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const root=join(dir,'cos'),file=join(dir,'request.md');
  await mkdir(root);
  await writeFile(file,body);
  await writeFile(join(root,'ledger.md'),'## 進行中\n| ID | 状態 |\n| --- | --- |\n');
  function run(bin,args,status){
    const r=spawnSync(bin,['--cos-root',root,...args],{encoding:'utf8',env:{...process.env,COS_BOARD_STATE_DIR:join(dir,'state')}});
    assert.equal(r.status,status,r.error?.message||r.stderr||r.stdout);
    return r.stdout;
  }
  const inbox=(...args)=>run('bin/cos-inbox',args,0);
  const reject=(...args)=>assert.equal(run('bin/cos-inbox',args,2),'');
  const check=status=>run('bin/cos-check',['--herdr',fakeHerdr],status);
  return {file,root,inbox,reject,check};
}

test('put は UTC 名の写しを 0600 で置き、パスを1行返す',async t=>{
  const {file,root,inbox}=await setup(t);
  const output=inbox('put','jp-sync',file);
  const path=output.trimEnd();
  assert.equal(output,path+'\n');
  assert.equal(dirname(path),join(root,'inbox','jp-sync'));
  assert.match(basename(path),/^\d{8}T\d{6}Z-request\.md$/);
  assert.equal((await stat(path)).mode&0o777,0o600);
  assert.equal(await readFile(path,'utf8'),body);
});

test('put は同じ key・元名・内容の未処理分だけ重複を抑える',async t=>{
  const {file,inbox}=await setup(t);
  const put=()=>inbox('put','jp',file).trim();
  const first=put();
  await writeFile(file,'変更');
  const second=put();
  assert.notEqual(first,second);
  assert.equal(await readFile(first,'utf8'),body);
  await writeFile(file,body);
  assert.equal(put(),first);
  const other=join(dirname(file),'other.md');
  await writeFile(other,body);
  assert.notEqual(inbox('put','jp',other).trim(),first);
  assert.equal((await readdir(dirname(first))).length,3);
  inbox('done','jp',basename(first));
  inbox('done','jp',basename(put()));
  assert.equal(await readFile(join(dirname(first),'done',basename(first)),'utf8'),body);
  assert.equal((await readdir(join(dirname(first),'done'))).length,2);
});

test('put は大文字小文字だけ違う既存の写しを上書きしない',async t=>{
  const {root,file}=await setup(t);
  const dir=join(root,'inbox','jp');
  await mkdir(dir,{recursive:true});
  const first=join(dir,'20261216T000000Z-Request.md');
  await writeFile(first,'先着');
  // 最初の候補だけ既存の写しと同じ秒にする。
  t.mock.method(Date.prototype,'toISOString',()=> '2026-12-16T00:00:00.000Z',{times:1});
  const next=await putInbox(root,'jp',file);
  assert.equal(await readFile(first,'utf8'),'先着');
  assert.equal(await readFile(next,'utf8'),body);
  assert.equal((await readdir(dir)).length,2);
});

test('done は大文字小文字だけ違う処理済みの写しを上書きしない',async t=>{
  const {root,inbox}=await setup(t);
  const dir=join(root,'inbox','jp'),done=join(dir,'done');
  await mkdir(done,{recursive:true});
  const first=join(done,'20261216T000000Z-Request.md');
  const name='20261216T000000Z-request.md';
  await writeFile(first,'先着');
  await writeFile(join(dir,name),body);
  inbox('done','jp',name);
  assert.equal(await readFile(first,'utf8'),'先着');
  const files=await readdir(done);
  assert.equal(files.length,2);
  assert.equal(await readFile(join(done,files.find(f=>f!==basename(first))),'utf8'),body);
  assert.deepEqual(await readdir(dir),['done']);
});

test('put は同じ元名の読めない写しを重複判定から外し、警告を残す',async t=>{
  const {root,file,inbox,check}=await setup(t);
  const dir=join(root,'inbox','jp');
  await mkdir(dir,{recursive:true});
  await symlink(file,join(dir,'20261201T000000Z-request.md'));
  const path=inbox('put','jp',file).trim();
  assert.equal(await readFile(path,'utf8'),body);
  assert.match(check(1),/^unreadable\tinbox\t[^\n]+\ninbox-pending\tjp\t/);
});

test('put は key と 1 MiB の境界を検査し、欠損・リンク・ディレクトリを拒否する',async t=>{
  const {file,inbox,reject}=await setup(t);
  for(const key of ['','../x','-x','X','a_b','x'.repeat(65)])reject('put',key,file);
  reject('put','jp',file+'.missing');
  await symlink(file,file+'.link');
  reject('put','jp',file+'.link');
  reject('put','jp',dirname(file));
  await writeFile(file,Buffer.alloc(1048577));
  reject('put','jp',file);
  await writeFile(file,Buffer.alloc(1048576));
  inbox('put','1'.repeat(64),file);
});

test('list は全件と key 別の4列を返し、done は指定の写しだけを移す',async t=>{
  const {file,inbox,reject}=await setup(t);
  assert.equal(inbox('list'),'');
  const a=inbox('put','a',file).trim(),b=inbox('put','b',file).trim();
  const row=(key,path)=>key+'\t'+basename(path)+'\t日本側の更新\tpr-created\n';
  assert.equal(inbox('list'),row('a',a)+row('b',b));
  assert.equal(inbox('list','b'),row('b',b));
  reject('done','a','../b/'+basename(b));
  inbox('done','a',basename(a));
  assert.equal(await readFile(join(dirname(a),'done',basename(a)),'utf8'),body);
  reject('done','a',basename(a));
  assert.equal(inbox('list'),row('b',b));
});

test('cos-check は inbox-pending をすぐ表示し、done 後に消す',async t=>{
  const {file,inbox,check}=await setup(t);
  const name=basename(inbox('put','jp',file).trim());
  assert.equal(check(1),'inbox-pending\tjp\tpr-created 「日本側の更新」が受け箱にあります（'+name+'）。cos-inbox done で印を付けるまで出ます\n');
  inbox('done','jp',name);
  assert.equal(check(0),'');
});

test('読めない写しは unreadable inbox にし、読める分は残す',async t=>{
  const {file,root,check}=await setup(t);
  const dir=join(root,'inbox','jp');
  await mkdir(dir,{recursive:true});
  await symlink(file,join(dir,'20261201T000000Z-link.md'));
  await writeFile(join(dir,'20261201T000000Z-ok.md'),body);
  assert.match(check(1),/^unreadable\tinbox\t[^\n]+\ninbox-pending\tjp\t/);
});
