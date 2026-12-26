import test from 'node:test';
import assert from 'node:assert/strict';
import {httpFixture,origin} from './one-tap-helpers.js';
import {setup} from './answer-helpers.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {readFile} from 'node:fs/promises';
const path='/api/answer-batch';
const item={taskId:'DEMO-101',ask:1,choice:1,openId:'open',read:false};
test('一括のヘッダー・件数・重複・余分な欄を入口で拒否する',async t=>{
  const {post}=await httpFixture(t,{readBoard:()=>({columns:[]})});
  for(const headers of [{Host:'evil.example'},{Origin:'https://evil.example'},{'X-CoS-Board-Token':''}])
    assert.equal((await post(path,{items:[item]},headers)).status,403);
  const items=Array.from({length:31},(_,i)=>({...item,ask:i+1}));
  for(const input of [{items},{items:[]},{items:[item],note:''},{items:[item,{...item,openId:'other'}]},{items:[{...item,auto:true}]},{items:[{...item,read:1}]}])
    assert.equal((await post(path,input)).status,400);
  assert.equal((await post(path,{items:items.slice(1)})).status,200);
});
test('1回の読み直しで個別に拒否し、残りの推奨だけを保存する',async t=>{
  const {args,dir,root}=await setup(t);
  const {open:{openId}}=await openAsk(args);
  const ask={number:1,openId,canAnswer:true,batch:{eligible:true,choice:1,needsRead:false}};
  const asks=[ask,{...ask,number:2,batch:{eligible:false}},{...ask,number:3,batch:{...ask.batch,needsRead:true}},{...ask,number:4},{...ask,number:5}];
  let reads=0;
  const {post,logs}=await httpFixture(t,{readBoard:()=>{reads++;return {columns:[{cards:[{id:args.id,kind:'task',asks}]}]};},answers:{submit:data=>putAnswer({...data,cosRoot:root})}});
  const items=[2,3,4,5,1].map(n=>({...item,ask:n,openId:n===5?'old':openId,choice:n===4?2:1}));
  delete items[1].read;
  const response=await post(path,{items});
  assert.equal(response.status,200);
  assert.equal(reads,1);
  const {results}=response.json();
  assert.deepEqual(results.map(r=>r.body.reason??r.status),['not_batchable','needs_read','not_recommended','open_mismatch',201]);
  assert.match(logs[0],/board batch$/);
  const saved=JSON.parse(await readFile(dir+'/1.answer.json'));
  assert.equal(saved.note,'');
  assert.equal(saved.auto,undefined);
});
for(const mode of ['view','answer'])test('remote '+mode+' の権限と CoS の読了を確かめる',async t=>{
  const ask={number:1,openId:'open',canAnswer:true,batch:{eligible:true,choice:1,needsRead:true}};
  const {post,pair}=await httpFixture(t,{remote:{origin,logins:['example'],mode},readBoard:()=>({columns:[],cosAsks:{asks:[ask]}}),
    answers:{submit:()=>({code:'ok',answer:{answerId:'abc'}})}});
  const headers={Cookie:await pair()};
  const send=read=>post(path,{items:[{...item,taskId:'cos',read}]},headers,true);
  if(mode==='view')assert.equal((await send(true)).status,403);
  else{
    assert.equal((await send(false)).json().results[0].body.reason,'needs_read');
    assert.equal((await send(true)).json().results[0].status,201);
  }
});
