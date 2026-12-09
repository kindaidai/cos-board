// アカウントを替えて会話をコピーした子は、Herdr の agent_session が新しい ID になり、子の中の ID（lead）は元のまま残る。
// tasks/<ID>/lead.herdr に Herdr の見る ID を置けば、ボードはどちらの ID でも主担当と認める（account-switch 依頼 1）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {leadAgent} from '../src/judge/lead-agent.js';
import {answerability} from '../src/answer/answerability.js';
import {paneSendEligibility} from '../src/answer/pane-send.js';
import {workRunView} from '../src/answer/work-run.js';
import {eligible as workEligible,agent as workAgent} from './work-run-fixture.js';
import {setup} from './answer-helpers.js';
import * as ops from '../src/answer/operations.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';

const row={id:'DEMO-101',workspace:'wD1',ledgerStateRaw:'作業中'};
const state={structureTrusted:true,workspace:'wD1',phase:'稼働',lead:{pane:'wD1:p1'}};
const agent=session=>({name:'DEMO-101',workspace_id:'wD1',pane_id:'wD1:p1',terminal_id:'term_demo',agent:'claude',agent_status:'idle',agent_session:session});
const herdr=session=>({ok:true,workspaces:[{workspace_id:'wD1',number:1,label:'デモ'}],agents:[agent(session)]});

test('agent_session が lead.herdr と同じなら主担当と認める',()=>{
  assert.ok(leadAgent({row,state,lead:'lead-session',leadHerdr:'herdr-session',herdr:herdr('herdr-session')}));
  assert.ok(leadAgent({row,state,lead:'lead-session',leadHerdr:'herdr-session',herdr:herdr('lead-session')}));
  assert.equal(leadAgent({row,state,lead:'lead-session',leadHerdr:'herdr-session',herdr:herdr('other')}),null);
  assert.equal(leadAgent({row,state,lead:'lead-session',leadHerdr:null,herdr:herdr('herdr-session')}),null);
  assert.equal(leadAgent({row,state,lead:'lead-session',leadHerdr:'',herdr:herdr('')}).name,'DEMO-101');
});

test('回答可否: lead.herdr で主担当を認め、公開の session は lead と比べる',()=>{
  const args={enabled:true,row,state,lead:'lead-session',leadHerdr:'herdr-session',herdr:herdr('herdr-session'),ask:{protocol:2,state:'waiting',open:{session:'lead-session'},rewritten:false}};
  assert.deepEqual(answerability(args),{ok:true});
  assert.equal(answerability({...args,ask:{...args.ask,open:{session:'herdr-session'}}}).code,'open_stale');
  assert.equal(answerability({...args,leadHerdr:null}).code,'lead_missing');
});

test('pane への送信: lead.herdr の会話でも送れる',()=>{
  const args={enabled:true,ledgerReady:true,row,state,lead:'lead-session',leadHerdr:'herdr-session',herdr:herdr('herdr-session'),ask:{number:1,protocol:2,state:'waiting',openId:'11111111-1111-4111-8111-111111111111',paneOnly:true,stale:false,rewritten:false},record:{open:{session:'lead-session'}},mixedProtocol:false,taskId:'DEMO-101'};
  assert.equal(paneSendEligibility(args).ok,true);
  assert.equal(paneSendEligibility({...args,leadHerdr:null}).code,'session_unknown');
});

test('作業の実行: lead.herdr の会話でも実行できる',()=>{
  const args={...workEligible(),lead:'lead-session',leadHerdr:'herdr-session',herdr:{ok:true,agents:[{...workAgent,agent_session:'herdr-session'}]},record:{open:{session:'lead-session'}}};
  const view=workRunView(args);
  assert.equal(view.runnable,true);
  assert.ok(view.steps.every(step=>step.canRun));
  assert.equal(workRunView({...args,leadHerdr:null}).code,'lead_missing');
});

test('ボード: lead.herdr があれば 迷子 にせず回答のボタンを出す',async t=>{
  const f=await setup(t);await ops.openAsk(f.args);
  await writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | wD1 |\n');
  await writeFile(join(f.dir,'../state.md'),'- 段階: 稼働\n- workspace: wD1\n- 主担当: 名前 DEMO-101 / pane wD1:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 2 | 作業 | 受領済み |\n');
  await writeFile(join(f.dir,'../report.log'),'1\t2026-11-30T00:00:00Z\t2\tneed-user\twD1:p1\task/1 を選ぶ');await writeFile(join(f.dir,'../brief.md'),'');
  const h=herdr('herdr-session'),fake={list:async kind=>({ok:true,stdout:JSON.stringify({result:kind==='agent'?{agents:h.agents}:{workspaces:h.workspaces}})})};
  const cardOf=async()=>buildBoard(await readSources({cosRoot:f.root,herdr:fake}),new Date('2026-11-30T00:00:00Z'),{answerEnabled:true}).columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101');
  assert.equal((await cardOf()).asks[0].answerBlocked?.code,'lead_missing');
  await writeFile(join(f.dir,'../lead.herdr'),'herdr-session\n');
  const card=await cardOf();
  assert.equal(card.asks[0].answerBlocked,null);
  assert.notEqual(card.rule,'6');
});
