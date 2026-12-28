import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createGh,resolveGh} from '../src/io/gh-cli.js';
import {createPrWatch} from '../src/io/pr-watch.js';
import {url,node,response} from './pr-fixture.js';
const urls=Array.from({length:25},(_,i)=>url.replace('/12','/'+(i+1)));
function setup(respond=()=>response()){
 let time=0;const calls=[],logs=[];
 const watch=createPrWatch({gh:async query=>{calls.push(query);return respond(query);},now:()=>time,log:line=>logs.push(line)});
 return {watch,calls,logs,set:ms=>time=ms};
}
test('watch is request-driven, single-flight and rate-limited with fair request scheduling',async()=>{
 let resolve;const f=setup(()=>new Promise(r=>resolve=r));assert.equal(f.calls.length,0);
 f.watch.request(urls);f.watch.request(urls);assert.equal(f.calls.length,1);
 resolve({kind:'exited',...response(Array(20).fill(node({mergeable:'UNKNOWN'})))});await f.watch.idle();
 f.set(4999);f.watch.request(urls);assert.equal(f.calls.length,1);
 f.set(5000);f.watch.request(urls);assert.equal(f.calls.length,2);
 assert.equal(f.calls[1].variables.n0,21);assert.equal(Object.keys(f.calls[1].variables).length,60);
 resolve({kind:'exited',...response(Array(20).fill(node()))});await f.watch.idle();
 assert.equal(f.watch.snapshot().entries.size,25);
});
test('open/closed/merged and UNKNOWN use their specified expiry',async()=>{
 for(const [extra,due] of [[{},60000],[{state:'CLOSED'},600000],[{state:'MERGED'},Infinity],[{mergeable:'UNKNOWN'},5000]]){
  const f=setup(()=>({kind:'exited',...response([node(extra)])}));f.watch.request([url]);await f.watch.idle();
  f.set(due===Infinity?3600000:due-1);f.watch.request([url]);assert.equal(f.calls.length,1);
  if(due!==Infinity){f.set(due);f.watch.request([url]);await f.watch.idle();assert.equal(f.calls.length,2);}
 }
 const f=setup(()=>({kind:'exited',...response([node({mergeable:'UNKNOWN'})])}));
 for(const t of [0,5000,10000,15000]){f.set(t);f.watch.request([url]);await f.watch.idle();}
 f.set(20000);f.watch.request([url]);assert.equal(f.calls.length,4);f.set(75000);f.watch.request([url]);await f.watch.idle();assert.equal(f.calls.length,5);
});
test('global failures back off, preserve successes and log each reason once',async()=>{
 let fail=false;const f=setup(()=>fail?{kind:'timeout'}:{kind:'exited',...response()});
 f.watch.request([url]);await f.watch.idle();fail=true;
 for(const t of [60000,90000,150000,270000]){f.set(t);f.watch.request([url]);await f.watch.idle();}
 assert.equal(f.calls.length,5);assert.ok(f.watch.snapshot().entries.get(url).status);assert.equal(f.logs.length,1);
 f.set(569999);f.watch.request([url]);assert.equal(f.calls.length,5);
 fail=false;f.set(570000);f.watch.request([url]);await f.watch.idle();assert.equal(f.watch.snapshot().problem,null);
});
test('partial global errors persist readable values and low rate pauses until reset',async()=>{
 const f=setup(()=>({kind:'exited',...response([node()],{errors:[{type:'RATE_LIMITED'}]})}));f.watch.request([url]);await f.watch.idle();assert.ok(f.watch.snapshot().entries.get(url).status);assert.equal(f.watch.snapshot().problem,'利用枠の上限');
 const low=response();const body=JSON.parse(low.stdout);body.data.rateLimit.remaining=499;body.data.rateLimit.resetAt=new Date(100000).toISOString();low.stdout=JSON.stringify(body);
 const g=setup(()=>({kind:'exited',...low}));g.watch.request([url]);await g.watch.idle();g.set(99999);g.watch.request([url]);assert.equal(g.calls.length,1);assert.equal(g.watch.snapshot().problem,'利用枠が少ないため止めています');g.set(100000);g.watch.request([url]);await g.watch.idle();assert.equal(g.calls.length,2);
});
test('individual error retains previous value and expires after ten minutes; unused URLs are forgotten',async()=>{
 let missing=false;const f=setup(()=>({kind:'exited',...response([missing?null:node()])}));f.watch.request([url]);await f.watch.idle();missing=true;f.set(60000);f.watch.request([url]);await f.watch.idle();
 assert.ok(f.watch.snapshot().entries.get(url).status);assert.ok(f.watch.snapshot().entries.get(url).error);
 f.set(659999);f.watch.request([url]);assert.equal(f.calls.length,2);f.set(660000);f.watch.request([url]);await f.watch.idle();assert.equal(f.calls.length,3);
 f.set(4260001);f.watch.request([]);assert.equal(f.watch.snapshot().entries.size,0);
});
test('gh resolves precedence and uses fixed argv, stdin and noninteractive env',async t=>{
 assert.equal(resolveGh({env:{}}),'gh');assert.equal(resolveGh({option:'none',env:{COS_BOARD_GH:'fake'}}),null);assert.equal(resolveGh({env:{COS_BOARD_GH:'fake'}}),'fake');
 const dir=await mkdtemp(join(tmpdir(),'pr-gh-'));t.after(()=>rm(dir,{recursive:true,force:true}));const calls=join(dir,'calls');
 const path=new URL('./fixtures/fake-gh.js',import.meta.url).pathname;
 const gh=createGh({path,env:{...process.env,FAKE_GH_CALLS:calls}});
 assert.equal((await gh({query:'query',variables:{}})).kind,'exited');
 const record=JSON.parse((await readFile(calls,'utf8')).trim());assert.deepEqual(record.args,['api','graphql','--hostname','github.com','--input','-']);assert.equal(record.prompt,'1');assert.equal(record.update,'1');
 assert.equal((await createGh({path:'/nonexistent/gh'})({})).kind,'missing');
 assert.equal((await createGh({path,timeoutMs:100,env:{...process.env,FAKE_GH_MODE:'hang'}})({query:'query',variables:{}})).kind,'timeout');
});

test('missing gh and timeout expose safe reasons without replacing snapshots',async()=>{
 for(const [kind,reason] of [['missing','gh が見つかりません'],['timeout','タイムアウト']]){
  const f=setup(()=>({kind}));f.watch.request(['not-a-pr',url+'?bad',url]);await f.watch.idle();
  assert.equal(f.watch.snapshot().problem,reason);assert.equal(f.watch.snapshot().entries.size,1);assert.deepEqual(f.calls[0].variables,{o0:'example',r0:'demo-backend',n0:12});
 }
});

test('expired rate limit cannot erase timeout backoff after reset',async()=>{
 let expired=false;const low=response(),body=JSON.parse(low.stdout);body.data.rateLimit.remaining=499;body.data.rateLimit.resetAt=new Date(100000).toISOString();low.stdout=JSON.stringify(body);
 const f=setup(()=>expired?{kind:'timeout'}:{kind:'exited',...low});
 f.watch.request([url]);await f.watch.idle();expired=true;f.set(100000);f.watch.request([url]);await f.watch.idle();
 assert.equal(f.watch.snapshot().problem,'タイムアウト');
 f.set(105000);f.watch.request([url]);assert.equal(f.calls.length,2);
 f.set(130000);f.watch.request([url]);await f.watch.idle();assert.equal(f.calls.length,3);
});
