import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createApp} from '../src/server/app.js';
import {createTurnWatch} from '../src/server/turn-watch.js';
import {parseOptions} from '../src/io/options.js';
import {createHerdr} from '../src/io/herdr-cli.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {fixtureDirectory,fakeHerdr,readCalls} from './helpers.js';
import {waitUntil} from './answer-helpers.js';

test('通知の起動引数と既定値を検証する',()=>{
 const defaults=parseOptions([]);assert.equal(defaults.notify,'herdr');assert.equal(defaults.notifyPermission,'on');
 for(const value of ['herdr','herdr-silent','none'])assert.equal(parseOptions(['--notify',value]).notify,value);
 assert.equal(parseOptions(['--notify-permission','off']).notifyPermission,'off');
 for(const args of [['--notify','bad'],['--notify'],['--notify-permission','yes'],['--notify-permission']])assert.throws(()=>parseOptions(args));
});
test('通知と2接続の5秒分の取得で同じキャッシュを使い agent list は6回以内',async t=>{
 const f=await fixtureDirectory(t),herdr=createHerdr({path:fakeHerdr,env:f.env});let time=0,timer;
 const server=createApp({herdr,now:()=>time,notify:'herdr-silent',notifyPermission:'off',readBoard:async()=>buildBoard(await readSources({cosRoot:f.root,herdr}),new Date('2026-11-30T00:00:00Z'))});
 assert.equal(typeof server.board,'function');
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const url=`http://127.0.0.1:${server.address().port}/api/board`;
 const watch=createTurnWatch({getBoard:server.board,notify:()=>({ok:true}),clock:{now:()=>time,setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{timer=null;}},log:()=>{}});t.after(()=>watch.stop());
 await watch.start();
 for(let second=0;second<=5;second++) {
   time=second*1000;
   const [,a,b]=await Promise.all([second?timer():Promise.resolve(),fetch(url),fetch(url)]);
   for(const response of [a,b]){const data=await response.json();assert.equal(data.settings.notify,'herdr-silent');assert.equal(data.settings.notifyPermission,'off');}
 }
 const count=(await readCalls(f.calls)).filter(a=>a[0]==='agent'&&a[1]==='list').length;assert.equal(count,6);
});
async function start(t,args=[],env={}) {
 const f=await fixtureDirectory(t);
 const ledger=join(f.root,'ledger.md');await writeFile(ledger,(await readFile(ledger,'utf8')).replace('主担当: 設計と plan','あなた: 次の操作を確認'));
 const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--cos-root',f.root,'--herdr',fakeHerdr,'--skill-path',fileURLToPath(new URL('./fixtures/chief-of-staff.md',import.meta.url)),...args],{env:{...f.env,...env}});
 let output='',errors='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>errors+=b);
 const exit=once(child,'exit');t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await exit;}});
 await waitUntil(()=>{if(child.exitCode!==null)throw Error(errors);return /^http:\/\/127.0.0.1:\d+/m.exec(output)?.[0];});
 return {...f,child,exit,errors:()=>errors};
}
test('CLIの起動直後に rate_limited でも再試行し、SIGTERMで終了する',{timeout:10000},async t=>{
 const f=await start(t,[],{FAKE_HERDR_NOTIFY_RATE:'1',FAKE_HERDR_SET:'turns'}),began=Date.now();
 await waitUntil(async()=>(await readCalls(f.calls)).filter(a=>a[0]==='notification').length>=2,{timeoutMs:7000});
 assert.ok(Date.now()-began>=900);
 f.child.kill('SIGTERM');const [code]=await f.exit;assert.equal(code,0);assert.equal((f.errors().match(/rate_limited/g)??[]).length,1);
});
test('CLIの notify none は通知を開始せず、SIGINTで終了する',{timeout:6000},async t=>{
 const f=await start(t,['--notify','none']);await new Promise(r=>setTimeout(r,1100));assert.equal((await readCalls(f.calls)).filter(a=>a[0]==='notification').length,0);
 f.child.kill('SIGINT');const [code]=await f.exit;assert.equal(code,0);
});
