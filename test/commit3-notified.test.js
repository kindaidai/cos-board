import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,rm,readFile,writeFile,lstat,symlink} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';import {once} from 'node:events';
import {createTurnWatch} from '../src/server/turn-watch.js';import {createApp} from '../src/server/app.js';
const mod=await import('../src/io/notified.js').catch(()=>null);
async function fixture(t){const directory=await mkdtemp(join(tmpdir(),'cos-notified-'));t.after(()=>rm(directory,{recursive:true,force:true}));return directory;}
async function store(directory,other={}){assert.ok(mod,'notified が未実装');return mod.createNotified({directory,port:4270,...other});}
const turn=(extra={})=>({key:'task:DEMO-101',kind:'manual',direct:false,title:'デモ',summary:'秘密の用件',since:'2026-12-01T00:00:00Z',sinceSource:'ledger',...extra});
function watch(t,notified,{turns=[turn()],checks=[],fail=false,reason='rate_limited'}={}){let time=0,timer,calls=0;const data={ledger:{ok:true},herdr:{ok:true},turns,checks,cos:{paneId:'wD1:p1'},columns:[]};const w=createTurnWatch({notified,getBoard:async()=>data,notify:async()=>{calls++;return fail?{ok:false,reason}:{ok:true};},clock:{now:()=>time,setTimeout(fn){timer=fn;return 1;},clearTimeout(){}},log:()=>{}});t.after(()=>w.stop());return {w,data,get calls(){return calls;},async at(ms){time=ms;await timer();}};}
test('通知の記録を0600で原子的に保存し、500件・ポート別・alive除外を守る',async t=>{
 const directory=await fixture(t),s=await store(directory),keys=new Map(Array.from({length:501},(_,i)=>['task:DEMO-101|'+i,new Date(i).toISOString()]));keys.set('alive:watch-dead',new Date().toISOString());await s.save(keys);
 const path=join(directory,'notified-4270.json'),saved=JSON.parse(await readFile(path));assert.equal(saved.version,1);assert.equal(Object.keys(saved.keys).length,500);assert.equal(saved.keys['task:DEMO-101|0'],undefined);assert.equal(saved.keys['alive:watch-dead'],undefined);assert.equal((await lstat(path)).mode&0o777,0o600);assert.equal((await store(directory)).entries().size,500);assert.equal((await store(directory,{port:4271})).entries().size,0);
});
test('不正な保存先はログ1行でメモリへ、壊れたJSONは空から安全に再開する',async t=>{
 const directory=await fixture(t),logs=[];await writeFile(join(directory,'notified-4270.json'),'broken');let s=await store(directory,{log:m=>logs.push(m)});assert.equal(s.entries().size,0);assert.equal(logs.length,1);await s.save(new Map());
 await rm(join(directory,'notified-4270.json'));await symlink(join(directory,'other'),join(directory,'notified-4270.json'));assert.equal(await store(directory,{log:m=>logs.push(m)}),null);assert.equal(logs.length,2);
 const path=join(directory,'not-a-directory');await writeFile(path,'file');assert.equal(await store(path,{log:m=>logs.push(m)}),null);assert.equal(logs.length,3);
});
test('成功した通知を再起動後に繰り返さず、30秒消えた鍵の削除も保存する',async t=>{
 const directory=await fixture(t),a=watch(t,await store(directory));await a.w.start();assert.equal(a.calls,1);a.w.stop();const b=watch(t,await store(directory));await b.w.start();assert.equal(b.calls,0);b.data.turns=[];await b.at(1000);await b.at(31000);b.w.stop();const c=watch(t,await store(directory));await c.w.start();assert.equal(c.calls,1);
 assert.doesNotMatch(await readFile(join(directory,'notified-4270.json'),'utf8'),/秘密/);
});
test('permissionSeqが同じなら再起動時の観測時刻だけでは通知し直さない',async t=>{
 const directory=await fixture(t),p=turn({key:'pane:wD1:p1',kind:'permission',paneId:'wD1:p1',permissionSeq:5,since:'one',sinceSource:'observed'}),a=watch(t,await store(directory),{turns:[p]});await a.w.start();a.w.stop();
 const b=watch(t,await store(directory),{turns:[{...p,since:'two'}]});await b.w.start();assert.equal(b.calls,0);b.data.turns[0].permissionSeq=6;await b.at(1000);assert.equal(b.calls,1);
});
test('見張りと打ち切りの鍵は保存せず、打ち切り中の警告だけを返す',async t=>{
 const directory=await fixture(t),a=watch(t,await store(directory),{turns:[],checks:[{kind:'watch-dead',message:'停止'}]});await a.w.start();a.w.stop();const b=watch(t,await store(directory),{turns:[],checks:[{kind:'watch-dead',message:'停止'}]});await b.w.start();assert.equal(b.calls,1);
 t.mock.method(console,'error',()=>{});const c=watch(t,await store(directory),{fail:true});await c.w.start();for(const ms of [1000,3000,7000,15000])await c.at(ms);assert.equal(c.calls,5);assert.match(c.w.warning(),/あなたの番の通知を出せませんでした（1 件）: rate_limited/);assert.equal((await store(directory)).entries().size,0);c.data.turns=[];await c.at(16000);await c.at(46000);assert.equal(c.w.warning(),null);
});
test('通知打ち切りの帯をHTTP取得ごとに足し、キャッシュのボードを汚さない',async t=>{
 let warning='あなたの番の通知を出せませんでした（1 件）: 失敗';const value={alerts:[]};const server=createApp({readBoard:async()=>value,notificationWarning:()=>warning});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}/api/board`;
 assert.deepEqual((await(await fetch(url)).json()).alerts,[{level:'warn',message:warning}]);assert.deepEqual(value.alerts,[]);warning=null;assert.deepEqual((await(await fetch(url)).json()).alerts,[]);
});
test('実CLIを同じポートで再起動しても保存済みの用件は再通知しない',async t=>{
 const {spawn}=await import('node:child_process'),{fakeHerdr,readCalls}=await import('./helpers.js'),{waitUntil}=await import('./answer-helpers.js'),directory=await fixture(t),cosRoot=join(directory,'cos'),stateDir=join(directory,'state'),calls=join(directory,'calls');await mkdir(cosRoot);await writeFile(join(cosRoot,'ledger.md'),'## 進行中\n| ID | 状態 | 次の一手（誰が・何を） |\n| --- | --- | --- |\n| DEMO-101 | 作業中 | あなた: 確認 |\n');
 async function start(port){const child=spawn(process.execPath,['bin/cos-board.js','--port',String(port),'--answers','off','--notify','herdr-silent','--cos-root',cosRoot,'--herdr',fakeHerdr],{env:{...process.env,COS_BOARD_STATE_DIR:stateDir,COS_BOARD_GH:'none',FAKE_HERDR_CALLS:calls}});let out='',err='';const closed=new Promise(r=>child.on('close',r));child.stderr.on('data',b=>err+=b);t.after(async()=>{if(child.exitCode===null)child.kill();await closed;});const url=await new Promise((r,j)=>{child.stdout.on('data',b=>{out+=b;if(out.includes('\n'))r(out.split('\n')[0]);});child.once('exit',c=>j(Error(c+' '+err)));});return {child,closed,url};}
 const first=await start(0);assert.equal((await(await fetch(first.url+'/api/board')).json()).turns.length,1);const port=Number(new URL(first.url).port),path=join(stateDir,`notified-${port}.json`);await waitUntil(async()=>{try{return Object.keys(JSON.parse(await readFile(path)).keys).length>0;}catch{return false;}});assert.equal((await readCalls(calls)).filter(c=>c[0]==='notification').length,1);first.child.kill();await first.closed;
 const second=await start(port);await fetch(second.url+'/api/board');await new Promise(r=>setTimeout(r,300));assert.equal((await readCalls(calls)).filter(c=>c[0]==='notification').length,1);
});
test('空の失敗理由でも打ち切り帯を出し、後続の保存にも打ち切り鍵を混ぜない',async t=>{
 const directory=await fixture(t),s=await store(directory),a=turn(),b=turn({key:'task:DEMO-102'});t.mock.method(console,'error',()=>{});const f=watch(t,s,{turns:[a,b],fail:true,reason:'\n '});await f.w.start();for(const ms of [1000,3000,7000,15000])await f.at(ms);assert.match(f.w.warning(),/（2 件）: 通知失敗/);
 f.data.turns=[b];await f.at(16000);await f.at(46000);assert.equal((await store(directory)).entries().size,0);assert.match(f.w.warning(),/（1 件）: 通知失敗/);
});
