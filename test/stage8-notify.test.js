import test from 'node:test';
import assert from 'node:assert/strict';
import {createHerdr} from '../src/io/herdr-cli.js';
import {fixtureDirectory,fakeHerdr,readCalls} from './helpers.js';

test('notify は空白区切りで渡し、文字数と制御文字を整える',async t=>{
 const f=await fixtureDirectory(t),herdr=createHerdr({path:fakeHerdr,env:f.env});
 assert.equal(typeof herdr.notify,'function');
 assert.deepEqual(await herdr.notify({title:'あなたの番\n'+'あ'.repeat(90),body:'-本文\t\x00'+'😀'.repeat(210),sound:'request'}),{ok:true});
 const [args]=await readCalls(f.calls);assert.deepEqual(args.slice(0,2),['notification','show']);
 assert.equal([...args[2]].length,80);assert.ok(!/[\x00-\x1f\x7f-\x9f]/.test(args[2]+args[4]));
 assert.equal([...args[4]].length,200);assert.ok(args[4].startsWith('-本文  '));assert.deepEqual([args[3],...args.slice(5)],['--body','--sound','request']);
 for(const sound of ['none','done'])assert.deepEqual(await herdr.notify({title:'要確認',body:'-本文',sound}),{ok:true});
 await assert.rejects(async()=>herdr.notify({title:' ',body:'本文',sound:'request'}));
 await assert.rejects(async()=>herdr.notify({title:'あなたの番',body:'本文',sound:'bad'}));
});
for(const [env,reason] of [[{FAKE_HERDR_NOTIFY_RATE:'1'},'rate_limited'],[{FAKE_HERDR_NOTIFY_FAIL:'1'},null]])test('notify は表示されなかった通知を失敗として返す '+JSON.stringify(env),async t=>{
 const f=await fixtureDirectory(t),herdr=createHerdr({path:fakeHerdr,env:{...f.env,...env}});
 assert.equal(typeof herdr.notify,'function');const r=await herdr.notify({title:'あなたの番',body:'本文',sound:'request'});
 assert.equal(r.ok,false);if(reason)assert.equal(r.reason,reason);else assert.ok(r.reason);
});

test('通知失敗の理由へ題と本文を転載しない',async t=>{
 const f=await fixtureDirectory(t),herdr=createHerdr({path:fakeHerdr,env:{...f.env,FAKE_HERDR_NOTIFY_FAIL:'1'}});
 const result=await herdr.notify({title:'あなたの番: 非公開の題',body:'非公開の本文',sound:'request'});
 assert.equal(result.ok,false);assert.doesNotMatch(result.reason,/非公開/);
});
