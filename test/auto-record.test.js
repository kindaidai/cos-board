import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {setup} from './answer-helpers.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {waitForAnswers} from '../src/answer/wait.js';
import {validateAnswerRecord,validateBoard,COLUMNS} from '../src/contract.js';
import {answerMessage} from '../public/answer.js';

const auto={reason:'pr-merged',urls:['https://github.com/o/r/pull/1']};
const actor={role:'board',session:null};
test('自動の答えだけに出どころが残り wait と ack に届く',async t=>{
  const {args,dir,root}=await setup(t);
  await writeFile(dir+'/1.md','# ask/1 [マージ] r#1\n- 種類: 作業\n## 作業\n'+auto.urls[0]);
  assert.equal((await openAsk(args)).code,'ok');
  const put={...args,choice:1,auto,actor};
  for(const patch of [{actor:args.actor},{choice:2,note:'不可'},{auto:{...auto,urls:[]}}])
    assert.equal((await putAnswer({...put,...patch})).code,'invalid');
  const {answer}=await putAnswer(put);
  assert.deepEqual(answer.auto,auto);
  for(const patch of [{choice:2},{by:'cos'},{auto:null},{auto:{...auto,urls:['bad']}},{auto:{...auto,urls:Array(11).fill(auto.urls[0])}},{auto:{...auto,reason:'other'}}])
    assert.equal(validateAnswerRecord({...answer,...patch},'answer'),false);
  assert.equal(validateAnswerRecord({...answer,auto:undefined},'answer'),true);
  assert.match(answerMessage(409,{code:'already_answered',answer}),/自動・マージを確認/);
  const result=await waitForAnswers({...args,ownerPid:123,intervalMs:10},{processInfo:async()=>({start:'開始',parent:1,command:'shell'}),alive:()=>true});
  assert.equal(result.code,0);
  const ack=spawnSync(process.execPath,['bin/cos-answer.js','--cos-root',root,'ack',args.id,'1'],{env:{...process.env,CLAUDE_CODE_SESSION_ID:'lead-session'},encoding:'utf8'});
  assert.match(ack.stdout,/# 自動で入った答え: 本人は押していない/);
});
test('問いに自動の答えは入らない',async t=>{
  const {args}=await setup(t);
  await openAsk(args);
  assert.equal((await putAnswer({...args,actor,choice:1,auto})).code,'invalid');
});
test('待ちの札の自動とまとめの不整合を拒む',()=>{
  const ask={needsMac:false,protocol:2,state:'waiting',openId:null,deadline:null,rewritten:false,choices:[],answer:null,canAnswer:false,answerBlocked:null,file:'1.md',number:1,answered:false,stale:false,title:'',question:'',options:[],request:null,since:null,body:'文',error:null};
  const board={generatedAt:'2026-11-27T06:00:00.000Z',refreshSeconds:1,ledger:{ok:true,lastSync:null,limit:8,activeCount:0},herdr:{ok:true},cosAsks:{asks:[ask],error:null,needsCheck:null,waiter:{alive:false}},turns:[],cos:null,alerts:[],drafts:[],columns:COLUMNS.map(([key,title])=>({key,title,available:true,cards:[]}))};
  assert.deepEqual(validateBoard(board),[]);
  const merge={urls:[],merged:false,auto:true,blocked:null},batch={eligible:true,choice:1,needsRead:false,blocked:null};
  for(const patch of [{merge:{...merge,merged:true}},{merge:{...merge,auto:false}},{batch:{...batch,choice:null}},{batch:{...batch,eligible:false}}]){
    board.cosAsks.asks=[{...ask,...patch}];
    assert.ok(validateBoard(board).length);
  }
});

test('終了を検知したら一時ファイルの書き込み後も公開しない',async t=>{
  const {args,dir}=await setup(t);
  await writeFile(dir+'/1.md','# ask/1 [マージ] r#1\n- 種類: 作業\n## 作業\n'+auto.urls[0]);
  await openAsk(args);
  let checks=0;
  const result=await putAnswer({...args,choice:1,actor,auto,stopping:()=>++checks>1});
  assert.equal(result.code,'invalid');
  const {readFile}=await import('node:fs/promises');
  await assert.rejects(readFile(dir+'/1.answer.json'),{code:'ENOENT'});
});
