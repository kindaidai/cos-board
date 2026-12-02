import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createApp} from '../src/server/app.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {readAskRecords} from '../src/answer/store.js';
import {setup,waitUntil} from './answer-helpers.js';
const token='a'.repeat(64);
async function fixture(t,options={}) {
 const f=await setup(t), opened=await openAsk(f.args);let reads=0;
 const readBoard=async()=>{reads++;const r=(await readAskRecords(f.root,f.args.id))[0];return {alerts:[],drafts:[],columns:[{cards:[{kind:'task',id:f.args.id,asks:[{number:1,openId:r.open.openId,canAnswer:!r.answer,answered:!!r.answer,answer:r.answer,answerBlocked:null}]}]}]};};
 const log=[];
 const server=createApp({readBoard,herdr:{},answers:{enabled:true,token,submit:args=>putAnswer({...args,cosRoot:f.root}),...options},log:line=>log.push(line)});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const url=`http://127.0.0.1:${server.address().port}`;
 const input={taskId:f.args.id,ask:1,openId:opened.open.openId,choice:1,note:'秘密の補足'};
 const headers={Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token};
 const post=(body=input,extra={})=>extra.Host ? new Promise((resolve,reject)=>{const req=request(url+'/api/answer',{method:'POST',headers:{...headers,...extra}},res=>{res.resume();resolve({status:res.statusCode});});req.on('error',reject);req.end(JSON.stringify(body));}) : fetch(url+'/api/answer',{method:'POST',headers:{...headers,...extra},body:typeof body==='string'?body:JSON.stringify(body)});
 return {...f,url,input,post,log,reads:()=>reads,readBoard};
}
const guards=[['Host',{Host:'evil.example'},403],['Origin無し',{Origin:''},403],['Origin別ポート',{Origin:'http://127.0.0.1:1'},403],['Origin別ホスト',{Origin:'https://evil.example'},403],['cross-site',{'Sec-Fetch-Site':'cross-site'},403],['same-site',{'Sec-Fetch-Site':'same-site'},403],['Content-Type',{'Content-Type':'text/plain'},400],['token無し',{'X-CoS-Board-Token':''},403],['token違い',{'X-CoS-Board-Token':'b'.repeat(64)},403],['token長さ違い',{'X-CoS-Board-Token':'a'},403]];
for(const [name,headers,status] of guards)test(`回答入口: ${name} を拒否してファイルを作らない`,async t=>{
 const f=await fixture(t);assert.equal((await f.post(f.input,headers)).status,status);await assert.rejects(readFile(join(f.dir,'1.answer.json')),{code:'ENOENT'});
});
for(const [name,body] of [['JSON','{'],['null',null],['array',[]],['ID',{taskId:'../x'}],['番号',{ask:0}],['整数',{ask:1.5}],['openId',{openId:2}],['choice',{choice:'1'}],['note',{note:null}],['欠落',{note:undefined}],['大きさ',{note:'あ'.repeat(6000)}]])test(`回答本文: ${name}`,async t=>{
 const f=await fixture(t);const input=body===null||typeof body==='string'||Array.isArray(body)?body:{...f.input,...body};assert.equal((await f.post(input)).status,400);await assert.rejects(readFile(join(f.dir,'1.answer.json')),{code:'ENOENT'});
});
test('正しい回答は一回だけ board と期待したopenIdで保存し、競合には先の答えを返す',async t=>{
 const f=await fixture(t);const responses=await Promise.all([f.post(),f.post()]);assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);const results=await Promise.all(responses.map(r=>r.json()));
 const answer=JSON.parse(await readFile(join(f.dir,'1.answer.json'),'utf8'));assert.equal(answer.by,'board');assert.equal(answer.openId,f.input.openId);assert.equal(answer.session,null);assert.ok(results.every(r=>r.answer.answerId===answer.answerId));
 assert.equal((await f.post()).status,409);assert.match(f.log.join('\n'),/answer DEMO-101 1 [\da-f]{8} board/);assert.doesNotMatch(f.log.join('\n'),/秘密|はい|aaaaaaaa/);
 for(const r of results)assert.ok(!JSON.stringify(r).includes(token));
});
test('canWrite と設定はキャッシュの外で要求ごとに計算する',async t=>{
 const f=await fixture(t);for(const [value,want] of [[null,false],[token,true],['b',false],[token,true]]){const r=await fetch(f.url+'/api/board',{headers:value?{'X-CoS-Board-Token':value}:{}});const b=await r.json();assert.equal(b.canWrite,want);assert.deepEqual(b.settings,{answers:'on',notify:'herdr',notifyPermission:'on',via:'local'});assert.ok(!JSON.stringify(b).includes(token));}assert.equal(f.reads(),1);
});
test('offなら回答入口を閉じる',async t=>{const f=await fixture(t,{enabled:false});assert.equal((await f.post()).status,404);const b=await(await fetch(f.url+'/api/board')).json();assert.equal(b.settings.answers,'off');assert.equal(b.canWrite,false);});
test('再読込後のopenIdと本文変更を拒否する',async t=>{
 const f=await fixture(t);let r=await f.post({...f.input,openId:'old'});assert.equal(r.status,409);assert.equal((await r.json()).reason,'open_mismatch');await writeFile(join(f.dir,'1.md'),'変更');r=await f.post();assert.equal(r.status,409);assert.equal((await r.json()).reason,'ask_changed');
});
for(const reason of ['lead_missing','ask_changed'])test(`再読込で ${reason} なら保存しない`,async t=>{
 const f=await fixture(t); // 判定はreadBoardの境界から返し、HTTPがそれを守ることを検証する
 const server=createApp({readBoard:async()=>({columns:[{cards:[{kind:'task',id:f.input.taskId,asks:[{number:1,openId:f.input.openId,canAnswer:false,answerBlocked:{code:reason,reason:'CoS の画面で答えてください'}}]}]}]}),answers:{enabled:true,token,submit:()=>{throw new Error('保存してはいけない');}}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}`;
 const r=await fetch(url+'/api/answer',{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token},body:JSON.stringify(f.input)});assert.equal(r.status,409);assert.equal((await r.json()).reason,reason);
});
test('同時の再読込は進行中の取得後に一度だけ読む',async t=>{
 let reads=0,release,postsReceived=0;const first=new Promise(r=>{release=r;});const server=createApp({readBoard:async()=>{reads++;if(reads===1)await first;return {columns:[]};},answers:{enabled:true,token,submit:()=>{throw Error();}}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}`;server.on('request',req=>{if(req.method==='POST')postsReceived++;});
 const get=fetch(url+'/api/board');await waitUntil(()=>reads===1);const posts=Array.from({length:3},()=>fetch(url+'/api/answer',{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token},body:JSON.stringify({taskId:'DEMO-101',ask:1,openId:'x',choice:1,note:''})}));await waitUntil(()=>postsReceived===3);assert.equal(reads,1);release();await get;for(const r of await Promise.all(posts))assert.equal(r.status,404);assert.equal(reads,2);
});

async function realFixture(t,{heartbeat=true}={}) {
 const f=await setup(t);await openAsk(f.args);
 await writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | wD1 |\n');
 await writeFile(join(f.dir,'../state.md'),'- 段階: 稼働\n- workspace: wD1\n- 主担当: 名前 DEMO-101 / pane wD1:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 2 | 作業 | 受領済み |\n');await writeFile(join(f.dir,'../brief.md'),'');
 const {randomUUID}=await import('node:crypto');if(heartbeat)await writeFile(join(f.dir,'wait.json'),JSON.stringify({version:1,task:'DEMO-101',session:'lead-session',owner:randomUUID(),pid:123,startedAt:new Date().toISOString(),at:new Date().toISOString()}));
 const {readSources}=await import('../src/io/read-sources.js'),{buildBoard}=await import('../src/judge/build-board.js');
 let lead=true;
 const herdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:{[kind==='agent'?'agents':'workspaces']:kind==='agent'?(lead?[{name:'DEMO-101',workspace_id:'wD1',pane_id:'wD1:p1',agent:'claude',agent_session:'lead-session',agent_status:'working'}]:[]):[{workspace_id:'wD1',number:1,label:'デモ'}]}})})};
 const server=createApp({herdr,readBoard:async()=>buildBoard(await readSources({cosRoot:f.root,herdr}),new Date(),{answerEnabled:true}),answers:{enabled:true,token,submit:args=>putAnswer({...args,cosRoot:f.root})},log:()=>{}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}`;
 const board=await(await fetch(url+'/api/board')).json();const input={taskId:'DEMO-101',ask:1,openId:board.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101').asks[0].openId,choice:1,note:''};
 return {...f,url,noLead:()=>{lead=false;},post:()=>fetch(url+'/api/answer',{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token},body:JSON.stringify(input)})};
}
test('実際のboardを経由しても再送にanswerIdを返す',async t=>{
 const f=await realFixture(t);const first=await f.post();assert.equal(first.status,201);const id=(await first.json()).answer.answerId;const duplicate=await f.post();assert.equal(duplicate.status,409);assert.equal((await duplicate.json()).answer.answerId,id);
});
test('待ち受けなしも記録でき、主担当消失は拒否する',async t=>{
 const f=await realFixture(t,{heartbeat:false});const r=await f.post();assert.equal(r.status,201);assert.equal((await r.json()).waiter,'none');
 assert.equal(JSON.parse(await readFile(join(f.dir,'1.answer.json'),'utf8')).by,'board');
 const missing=await realFixture(t,{heartbeat:false});missing.noLead();const rejected=await missing.post();assert.equal(rejected.status,409);assert.equal((await rejected.json()).reason,'lead_missing');
});

for(const taskId of ['DEMO-101','cos'])for(const after of ['waiter消失','read失敗'])test(`waiterは保存前の観測を保つ: ${taskId} ${after}`,async t=>{
 const f=await fixture(t);let saved=false,reads=0;
 const server=createApp({answers:{enabled:true,token,submit:async()=>{saved=true;return {code:'ok',answer:{answerId:'12345678-demo',by:'board',at:new Date().toISOString(),choice:1,choiceText:'はい',note:''}};}},readBoard:async()=>{
  reads++;if(saved&&after==='read失敗')throw Error('保存後にボードを読めない');
  const target={kind:'task',id:taskId,waiter:{alive:!saved},asks:[{number:1,openId:f.input.openId,canAnswer:true}]};
  return {drafts:[],columns:[{cards:taskId==='cos'?[]:[target]}],...(taskId==='cos'?{cosAsks:target}:{})};
 },herdr:{},log:()=>{}});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}`;
 const r=await fetch(url+'/api/answer',{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token},body:JSON.stringify({...f.input,taskId})});assert.equal(r.status,201);assert.equal((await r.json()).waiter,'alive');assert.equal(saved,true);assert.equal(reads,1);
});
