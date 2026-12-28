import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readdir,readFile,symlink,chmod} from 'node:fs/promises';
import {setup} from './relay-helper.js';

test('中継は送り元と宛先集合と本文で重複排除し report.log を作らない',async t=>{
 const {report,path,get}=await setup(t);
 for(const [id,to] of [['foo','bar,cos'],['foo','cos,bar'],['baz','bar,cos']]){
  const r=report(id,'1','relay',to,'頼み');
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout,'中継を記録しました: '+id+'/relay/1 → '+to+'\n');
  assert.equal((await get('relay/'+id+'.1.json')).kind,'relay');
 }
 assert.equal((await readdir(path('relay'))).length,2);
 await assert.rejects(readFile(path('tasks/foo/report.log')),{code:'ENOENT'});
});

test('宛先・本文・主担当の拒否は記録を残さない',async t=>{
 const {report,path,cli}=await setup(t);
 for(const to of ['foo','bar,','../','bar,baz,cos,x,y,z'])assert.equal(report('foo','1','relay',to,'頼み').status,2);
 assert.match(report('foo','1','relay','none','頼み').stderr,/CoS に任せるなら宛先を cos に/);
 assert.equal(report('foo','1','relay','bar','あ'.repeat(501)).status,2);
 assert.equal(cli('report',['foo','1','relay','bar','頼み'],'no').status,4);
 await assert.rejects(readdir(path('relay')),{code:'ENOENT'});
});

test('報告追記の失敗より先に archive 宛の確認待ちができ、再試行で同じ番号を使う',async t=>{
 const {path,put,get,report}=await setup(t);
 await mkdir(path('archive/tasks/old'),{recursive:true});
 const log=path('tasks/foo/report.log'),send=()=>report('foo','1','note','old へ渡してほしい');
 await put('tasks/foo/report.log','');
 await chmod(log,0o400);
 assert.equal(send().status,3);
 const first=await get('relay/foo.1.json');
 assert.deepEqual(first.hints,['old']);
 assert.equal(first.seq,1);
 await chmod(log,0o600);
 const r=send();
 assert.equal(r.status,0,r.stderr);
 assert.match(r.stderr,/知らせ: .*foo\/relay\/1/);
 assert.deepEqual(await readdir(path('relay')),['foo.1.json']);
 assert.match(await readFile(log,'utf8'),/^1\t.*old へ渡してほしい\n$/);
});

test('置き場が symlink なら報告も残さず、常駐の報告は判定しない',async t=>{
 const {path,put,report}=await setup(t);
 await symlink(path('tasks/bar'),path('relay'));
 const send=()=>report('foo','1','note','CoS へお願いします');
 assert.equal(send().status,3);
 await assert.rejects(readFile(path('tasks/foo/report.log')),{code:'ENOENT'});
 await put('tasks/foo/state.md','- 常駐: はい\n');
 assert.equal(send().status,0);
 assert.deepEqual(await readdir(path('tasks/bar')),['lead']);
});

test('頼みの言い回しがない報告は archive を読めなくても記録する',async t=>{
 const {report,path}=await setup(t);
 await symlink(path('tasks'),path('archive'));
 const r=report('foo','1','working','調査中');
 assert.equal(r.status,0,r.stderr);
 assert.equal(r.stderr,'');
});

test('空白だけの中継は保存先を作る前に使い方の誤りとして断る',async t=>{
 const {report,path}=await setup(t);
 assert.equal(report('foo','1','relay','bar','　').status,2);
 await assert.rejects(readdir(path('relay')),{code:'ENOENT'});
});
