import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {setup,heading} from './relay-helper.js';

test('list は誰でも読めるが、閉じるのは CoS だけ。cos 宛には note が必要',async t=>{
 const {report,relay,cli,get}=await setup(t);
 assert.equal(report('foo','1','relay','cos','依頼').status,0);
 assert.match(cli('relay',['list','foo'],'other').stdout,/^foo\/relay\/1\trelay\tcos\t\S+\t依頼\n$/);
 assert.equal(relay('list','bar').stdout,'');
 for(const actor of ['lead','other'])assert.equal(cli('relay',['drop','foo','1','理由'],actor).status,4);
 const done=(...args)=>relay('done','foo','1',...args).status;
 assert.equal(done(),2);
 assert.equal(done('--note','あ'.repeat(201)),2);
 assert.equal(done('--note','済み'),0);
 assert.equal((await get('relay/foo.1.closed.json')).note,'済み');
 assert.equal(done('--note','済み'),3);
 assert.equal(relay('list').stdout,'');
});

test('CoS が送り元の主担当でもあるとき、その中継を自分で閉じられる',async t=>{
 const {report,relay,put,cli}=await setup(t);
 assert.equal(report('foo','1','relay','cos','依頼').status,0);
 assert.equal(report('foo','1','relay','bar','別の依頼').status,0);
 await put('tasks/foo/lead','chief');
 assert.equal(cli('relay',['drop','foo','1','理由'],'lead').status,4);
 assert.equal(relay('done','foo','1','--note','済み').status,0);
 assert.equal(relay('drop','foo','2','理由').status,0);
});

test('done は宛先不足・未送信・別節・境目違い・重複見出しを断り、全件送達後だけ閉じる',async t=>{
 const {report,relay,state,put,get,path}=await setup(t);
 report('foo','1','relay','bar,baz','依頼');
 const done=(...pairs)=>relay('done','foo','1',...pairs);
 const both=()=>done('bar:1','baz:1');
 await state('bar','受領済み');
 await put('tasks/bar/brief.md',heading+'foo/relay/1');
 assert.equal(done('bar:1').status,2);
 await state('baz','未送信');
 const brief=body=>put('tasks/baz/brief.md',heading+body);
 await brief('foo/relay/1');
 assert.equal(both().status,2);
 assert.match(both().stderr,/未送信/);
 await state('baz','送信済み');
 for(const body of ['other-foo/relay/1','foo/relay/11','foo/relay/1/','## 依頼 2（2026-01-01 01:00）\nfoo/relay/1',heading+'foo/relay/1']){
  await brief(body);
  assert.equal(both().status,2,body);
 }
 assert.deepEqual(await readdir(path('relay')),['foo.1.json']);
 await brief('参照 foo/relay/1.');
 assert.equal(both().status,0);
 assert.deepEqual((await get('relay/foo.1.closed.json')).delivered,[{to:'bar',request:1},{to:'baz',request:1}]);
});

test('壊れた閉じた記録は残して閉じ直し、壊れた開いた記録は drop だけ許す',async t=>{
 const {put,report,relay,get,path}=await setup(t);
 report('foo','1','relay','cos','依頼');
 await put('relay/foo.1.closed.json','{');
 await put('relay/foo.2.json','{}');
 const list=relay('list');
 assert.equal(list.status,5);
 assert.match(list.stderr,/foo\.1\.closed\.json/);
 assert.match(list.stdout,/foo\/relay\/1/);
 assert.equal(relay('done','foo','1','--note','済み').status,0);
 assert.equal((await get('relay/foo.1.closed-2.json')).result,'done');
 assert.equal(await readFile(path('relay/foo.1.closed.json'),'utf8'),'{');
 assert.equal(relay('done','foo','2','--note','済み').status,5);
 assert.equal(relay('drop','foo','2',' ').status,2);
 assert.equal(relay('drop','foo','2','破損').status,0);
 assert.equal((await get('relay/foo.2.closed.json')).result,'dropped');
 assert.equal(relay('list').status,0);
});
