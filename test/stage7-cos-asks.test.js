import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {question} from './answer-helpers.js';
import * as ops from '../src/answer/operations.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {validateBoard,COS_TASK_ID} from '../src/contract.js';
import {cosAnswerability} from '../src/answer/answerability.js';

import {cosFixture,now,agent,herdr,fakeHerdr,ledger} from './stage7-helpers.js';
const board=async root=>buildBoard(await readSources({cosRoot:root,herdr:fakeHerdr}),now,{answerEnabled:true});
test('CoS は open の確認だけを独立した契約と一覧に出し、カードを増やさない',async t=>{
 const f=await cosFixture(t);await writeFile(join(f.dir,'2.md'),'下書き');
 const b=await board(f.root);assert.equal(COS_TASK_ID,'cos');assert.deepEqual(validateBoard(b),[]);
 assert.equal(b.cosAsks.asks.length,1);assert.equal(b.cosAsks.error,null);assert.equal(b.cosAsks.needsCheck,null);assert.equal(b.cosAsks.waiter.alive,true);
 assert.equal(b.cosAsks.asks[0].canAnswer,true);assert.equal(b.cosAsks.asks[0].stale,false);
 const turn=b.turns.find(t=>t.taskId==='cos');assert.equal(turn.key,'ask:cos:1.md');assert.equal(turn.label,'cos-1');assert.equal(turn.title,'CoS の確認');assert.equal(turn.direct,false);assert.equal(turn.paneId,null);assert.deepEqual(turn.workspace,{id:'wC1',number:1});assert.equal(turn.canFocus,true);
 assert.ok(!b.columns.flatMap(c=>c.cards).some(c=>c.id==='cos'));
 for(const key of ['cosAsks']){const copy=structuredClone(b);delete copy[key];assert.ok(validateBoard(copy).length);}
 const copy=structuredClone(b);copy.cosAsks.asks[0].canAnswer='yes';assert.ok(validateBoard(copy).length);
 await rm(join(f.root,'tasks','cos'),{recursive:true});const empty=await board(f.root);
 assert.deepEqual(empty.cosAsks,{asks:[],error:null,needsCheck:null,waiter:{alive:false}});assert.ok(!empty.alerts.some(a=>a.message.startsWith('CoS の確認:')));
});
test('台帳の予約 ID は通常のタスクとして残し CoS の確認を止める',async t=>{
 const f=await cosFixture(t);await writeFile(join(f.root,'ledger.md'),ledger+'| cos | 作業中 | 衝突 | wC1 |\n');
 const b=await board(f.root);assert.equal(b.turns.find(t=>t.taskId==='cos').label,'cos-1');assert.equal(b.cosAsks.asks.length,0);assert.match(b.cosAsks.error,/ID cos は CoS の確認用/);assert.equal(b.cosAsks.waiter.alive,false);assert.ok(b.columns.flatMap(c=>c.cards).some(c=>c.id==='cos'));
 assert.equal(b.alerts.filter(a=>a.message.startsWith('CoS の確認:')).length,1);
});
test('CoS の要確認は記録エラー、60秒の未受領、書換えの順',async t=>{
 const f=await cosFixture(t);await ops.putAnswer({...f.args,choice:1,now:new Date(+now-59999)});assert.equal((await board(f.root)).cosAsks.needsCheck,null);
 const path=join(f.dir,'1.answer.json'),a=JSON.parse(await readFile(path));a.at=new Date(+now-60000).toISOString();await writeFile(path,JSON.stringify(a));
 let b=await board(f.root);assert.equal(b.cosAsks.needsCheck,'答えが届いていない可能性（cos-1）');assert.equal(b.alerts.filter(a=>a.message.includes('答えが届いていない')).length,1);assert.equal(b.turns.filter(t=>t.taskId==='cos').length,0);
 await writeFile(join(f.dir,'1.md'),question+'変更');assert.equal((await board(f.root)).cosAsks.needsCheck,'答えが届いていない可能性（cos-1）');
 await ops.ackAnswer(f.args);assert.equal((await board(f.root)).cosAsks.needsCheck,'公開後に確認が書き換えられた（cos-1）');
 await ops.markApplied(f.args);assert.equal((await board(f.root)).cosAsks.needsCheck,null);
 await writeFile(join(f.dir,'1.ack.json'),'{');b=await board(f.root);assert.match(b.cosAsks.needsCheck,/CoS の確認の記録を読めない（cos-1:/);assert.ok(b.cosAsks.error);assert.equal(b.alerts.filter(a=>a.message.startsWith('CoS の確認:')).length,2);
});
const eligibility={enabled:true,cos:{pane:'wC1:p1',session:'cos-session'},lead:'cos-session',herdr,ask:{protocol:2,state:'waiting',open:{session:'cos-session'},rewritten:false},heartbeat:{session:'cos-session',at:now.toISOString()},now};
for(const [name,change] of [
 ['herdr失敗',{herdr:{ok:false}}],['lead無し',{lead:null}],['agent無し',{herdr:{...herdr,agents:[]}}],['agent重複',{herdr:{...herdr,agents:[agent,agent]}}],['pane違い',{cos:{...eligibility.cos,pane:'wC1:p2'}}],['state session違い',{cos:{...eligibility.cos,session:'old'}}],['agent session違い',{herdr:{...herdr,agents:[{...agent,agent_session:'old'}]}}],['claude以外',{herdr:{...herdr,agents:[{...agent,agent:'codex'}]}}],
])test('CoS 回答可否 lead_missing: '+name,()=>assert.equal(cosAnswerability({...eligibility,...change}).code,'lead_missing'));
test('CoS 回答可否は共通ガードの順を保ち混在を見ない',()=>{
 assert.deepEqual(cosAnswerability(eligibility),{ok:true});assert.deepEqual(cosAnswerability({...eligibility,ask:{...eligibility.ask,mixedProtocol:true}}),{ok:true});
 assert.deepEqual(cosAnswerability({...eligibility,herdr:{...herdr,agents:[{...agent,agent_session:''}]}}),{ok:true});
 for(const [code,change] of [['disabled',{enabled:false}],['not_open',{ask:{protocol:1}}],['record_error',{ask:{...eligibility.ask,state:'error',error:'破損'}}],['open_stale',{ask:{...eligibility.ask,open:{session:'old'}}}],['ask_changed',{ask:{...eligibility.ask,rewritten:true}}],['already_answered',{ask:{...eligibility.ask,state:'answered'}}]])assert.equal(cosAnswerability({...eligibility,...change}).code,code);
 assert.equal(cosAnswerability({...eligibility,heartbeat:null,deliveryInProgress:true}).ok,true);
});
// 2026-12-13 に Herdr で CoS の pane の名前が消え、cos-157 以降のボタンが出なくなった。CoS は cos.state の pane と会話の ID で特定する。
test('CoS 回答可否は agents タブの名前が空でも pane と会話の ID が合えば答えられる',()=>{
 assert.deepEqual(cosAnswerability({...eligibility,herdr:{...herdr,agents:[{...agent,name:null}]}}),{ok:true});
 assert.deepEqual(cosAnswerability({...eligibility,herdr:{...herdr,agents:[{...agent,name:null},{...agent,name:'other-task',pane_id:'wC2:p1',workspace_id:'wC2',agent_session:'other'}]}}),{ok:true});
});
for(const [name,agents] of [
 ['pane に別の名前',[{...agent,name:'other-task'}]],
 ['別の pane にも cos',[{...agent,name:null},{...agent,pane_id:'wC2:p1',workspace_id:'wC2',agent_session:'other'}]],
 ['同じ pane に 2 つ',[{...agent,name:null},{...agent,name:null}]],
])test('CoS 回答可否 lead_missing: '+name,()=>assert.equal(cosAnswerability({...eligibility,herdr:{...herdr,agents}}).code,'lead_missing'));
test('名前の無い CoS の pane でもボードの cos の確認にボタンが出る',async t=>{
 const f=await cosFixture(t);
 const unnamed={list:async kind=>kind==='agent'?{ok:true,stdout:JSON.stringify({result:{agents:[{...agent,name:null}]}})}:fakeHerdr.list(kind)};
 const b=buildBoard(await readSources({cosRoot:f.root,herdr:unnamed}),now,{answerEnabled:true});
 assert.equal(b.cosAsks.asks[0].canAnswer,true);assert.equal(b.turns.find(t=>t.taskId==='cos').canAnswer,true);
});
for(const [age,state,allowed] of [[0,'answered',true],[600000,'acked',true],[600001,'answered',false],[-1,'answered',false],[0,'applied',false]])test(`CoS 配達中 ${state} ${age}ms`,async t=>{
 const f=await cosFixture(t);await writeFile(join(f.dir,'2.md'),question);await ops.openAsk({...f.args,ask:2});await ops.putAnswer({...f.args,choice:1,now:new Date(+now-age)});
 if(['acked','applied'].includes(state))await ops.ackAnswer(f.args);if(state==='applied')await ops.markApplied(f.args);await rm(join(f.dir,'wait.json'));
 const ask=(await board(f.root)).cosAsks.asks.find(a=>a.number===2);assert.equal(ask.canAnswer,true);
});

test('壊れた公開記録も確認を残し record_error と警告を出す',async t=>{
 const f=await cosFixture(t);await writeFile(join(f.dir,'1.open.json'),'{');
 const b=await board(f.root);assert.equal(b.cosAsks.asks.length,1);assert.equal(b.cosAsks.asks[0].state,'error');
 assert.equal(b.cosAsks.asks[0].answerBlocked.code,'record_error');assert.match(b.cosAsks.error,/JSON を読めません/);assert.match(b.cosAsks.needsCheck,/CoS の確認の記録を読めない（cos-1:/);
 assert.equal(b.alerts.filter(a=>a.message.startsWith('CoS の確認:')).length,2);
});
