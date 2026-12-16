import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {gunzipSync} from 'node:zlib';
import {createApp} from '../src/server/app.js';
import {setup} from './answer-helpers.js';

const path='/api/timeline';
const origin='https://board.example.ts.net',token='b'.repeat(64);
const remote={origin,mode:'view',logins:['demo@example.com']};
const headers={Host:'board.example.ts.net','Tailscale-User-Login':remote.logins[0]};

async function fixture(t,options={}){
  const {root}=await setup(t);
  const board={generatedAt:'2026-01-01T00:00:00Z'};
  const calls=[];
  let reads=0;
  const server=createApp({remote,stateDir:root,cosRoot:root,answers:{enabled:false,token},
    now:()=>Date.parse(board.generatedAt),log:()=>{},
    readBoard:async()=>{reads++;return board;},
    readTimeline:input=>{calls.push(input);return {hours:input.hours,tasks:[]};},...options});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  function send(url,opts={},body){
    return new Promise((resolve,reject)=>{
      const req=request(base+url,opts,res=>{
        const chunks=[];
        res.on('data',chunk=>chunks.push(chunk));
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
      });
      req.on('error',reject);
      req.end(body);
    });
  }
  return {send,base,board,calls,reads:()=>reads};
}

test('同じ board の世代を渡し、既定と数値の hours を返す',async t=>{
  const f=await fixture(t);
  for(const [query,hours] of [['',12],['?hours=6',6],['?hours=72',72]]){
    const r=await f.send(path+query);
    assert.equal(r.status,200);
    assert.deepEqual(JSON.parse(r.bytes),{hours,tasks:[]});
    assert.equal(f.calls.at(-1).board,f.board);
  }
  assert.equal(f.reads(),1);
});

test('履歴を同じ board・hours ごとに一度だけ計算し、世代が変われば作り直す',async t=>{
  let time=0;
  const f=await fixture(t,{now:()=>time,readBoard:async()=>({generatedAt:new Date(time).toISOString()})});
  const responses=await Promise.all([f.send(path),f.send(path+'?hours=12')]);
  time=999;
  responses.push(await f.send(path+'?hours=6'),await f.send(path));
  time=1000;
  responses.push(await f.send(path));
  assert.deepEqual(responses.map(r=>JSON.parse(r.bytes).hours),[12,12,6,12,12]);
  assert.deepEqual(f.calls.map(c=>[Date.parse(c.board.generatedAt),c.hours]),[[0,12],[0,6],[1000,12]]);
});

test('未解決のボードから履歴を作らない',async t=>{
  const started=Promise.withResolvers(),held=Promise.withResolvers();
  const f=await fixture(t,{readBoard:()=>{started.resolve();return held.promise;}});
  const response=f.send(path);
  const first=await Promise.race([started.promise.then(()=>'started'),response.then(()=>'response')]);
  const count=f.calls.length;
  held.resolve(f.board);
  assert.equal(first,'started');
  assert.equal(count,0);
  assert.equal((await response).status,200);
  assert.equal(f.calls[0].board,f.board);
});

test('不正な hours・POST・未配線を拒否',async t=>{
  const f=await fixture(t);
  for(const value of ['','0','73','abc','1.5','01','1&hours=2']){
    const r=await f.send(path+'?hours='+value);
    assert.equal(r.status,400,value);
    assert.deepEqual(JSON.parse(r.bytes),{error:'hours は 1〜72 の整数です'});
  }
  assert.equal((await f.send(path,{method:'POST'})).status,404);
  assert.equal(f.reads(),0);
  const absent=await fixture(t,{readTimeline:undefined});
  assert.equal((await absent.send(path)).status,404);
});

test('未登録は検証より先に401、登録済み view は gzip と no-store',async t=>{
  const f=await fixture(t);
  for(const query of ['','?hours=0']){
    const r=await f.send(path+query,{headers});
    assert.equal(r.status,401);
    assert.equal(JSON.parse(r.bytes).code,'pair_required');
  }
  assert.equal(f.reads(),0);
  const post={method:'POST',headers:{'Content-Type':'application/json'}};
  const code=await f.send('/api/pair-code',{...post,headers:{...post.headers,Origin:f.base,'X-CoS-Board-Token':token}},'{}');
  const pair=await f.send('/api/pair',{...post,headers:{...headers,...post.headers,Origin:origin}},
    JSON.stringify({code:JSON.parse(code.bytes).code}));
  assert.equal(pair.status,204);
  const Cookie=pair.headers['set-cookie'][0].split(';')[0];
  const r=await f.send(path,{headers:{...headers,Cookie,'Accept-Encoding':'gzip'}});
  assert.equal(r.status,200);
  assert.equal(r.headers['content-encoding'],'gzip');
  assert.equal(r.headers['cache-control'],'no-store');
  assert.deepEqual(JSON.parse(gunzipSync(r.bytes)),{hours:12,tasks:[]});
});
