import test from 'node:test';
import assert from 'node:assert/strict';
import {judgeWaitPeer} from '../src/judge/wait-peer.js';

const at='2026-12-01T00:00:00Z',later='2026-12-01T01:00:00Z',limit=86400000;
const id='DEMO-102',self='DEMO-101',report={at,text:id+' 待ち'};
const peer=(state,extra={})=>({id,reportsReadable:true,reports:[{state,at:later}],...extra});
const judge=(tasks,extra={})=>judgeWaitPeer({report,self,tasks,now:Date.parse(at)+25*3600000,limit,...extra});
const expected=(cause,hours=25)=>({peers:[{id,cause}],hours});

test('archive は ids にない movedAt のキーも候補にする',()=>{
 assert.deepEqual(judge([],{archive:{ok:true,ids:[],movedAt:{[id]:later}}}),expected('archived'));
});

test('現役と archive の不正な ID は候補から外す',()=>{
 const invalid='-bad';
 const archive={ok:true,ids:[invalid],movedAt:{[invalid]:later}};
 for(const tasks of [[],[peer('done',{id:invalid})]])
  assert.equal(judge(tasks,{archive,report:{at,text:invalid}}),null);
});

for(const cause of ['done','active','archived'])test(cause+' は現在時刻を含み未来を除く',()=>{
 const time=Date.parse(at)+25*3600000,stamp=new Date(time).toISOString();
 const state=cause==='done'?'done':'working';
 const tasks=cause==='archived'?[]:[peer(state,{reports:[{state,at:stamp}]})];
 const archive={ok:true,ids:[id],movedAt:{[id]:stamp}};
 assert.deepEqual(judge(tasks,{archive,now:time}),expected(cause));
 assert.equal(judge(tasks,{archive,now:time-1}),null);
});

test('待ちの報告より後の done はすぐに出て、再報告で消える',()=>{
 const tasks=[peer('done')];
 assert.deepEqual(judge(tasks,{now:Date.parse(later)}),expected('done',1));
 for(const time of [later,'2026-12-01T02:00:00Z'])assert.equal(judge(tasks,{report:{...report,at:time}}),null);
});

test('24時間超で新しい状態報告があるときだけ active',()=>{
 assert.deepEqual(judge([peer('working')]),expected('active'));
 assert.equal(judge([peer('working')],{now:Date.parse(at)+limit}),null);
 assert.equal(judge([peer('note')]),null);
 assert.equal(judge([peer('working',{reports:[]})]),null);
});

test('archive だけにある相手は報告後の移動に限る',()=>{
 const archive={ok:true,ids:[id],movedAt:{[id]:later}};
 assert.deepEqual(judge([],{archive}),expected('archived'));
 for(const movedAt of [undefined,{[id]:at},{[id]:'不正'}])assert.equal(judge([],{archive:{...archive,movedAt}}),null);
 assert.equal(judge([],{archive:{...archive,ok:false}}),null);
 for(const extra of [{draft:true},{resident:true},{reportsReadable:false}])assert.equal(judge([peer('done',extra)],{archive}),null);
});

test('自分、cos、別の語の一部は除く',()=>{
 assert.equal(judge([peer('done'),peer('done',{id:self}),peer('done',{id:'cos'})],{report:{at,text:'DEMO-101 cos DEMO-102-b'}}),null);
});
