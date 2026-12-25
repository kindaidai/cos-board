import test from 'node:test';
import assert from 'node:assert/strict';
import {answerability} from '../src/answer/answerability.js';
import {paneSendEligibility} from '../src/answer/pane-send.js';
import {workRunEligibility} from '../src/answer/work-run.js';
import {STATE,PHASE} from '../src/contract.js';

const state=phase=>({structureTrusted:true,phase,workspace:'wD1',lead:{name:'DEMO-101',pane:'wD1:p1'}});
const agent={name:'DEMO-101',pane_id:'wD1:p1',workspace_id:'wD1',agent:'claude',agent_session:'lead-session',agent_status:'idle'};
const args=(phase,change={})=>({enabled:true,row:{id:'DEMO-101',ledgerStateRaw:STATE.DRAFT,workspace:'wD1'},state:state(phase),lead:'lead-session',
  herdr:{ok:true,workspaces:[{workspace_id:'wD1'}],agents:[agent]},ask:{protocol:2,state:'waiting',open:{session:'lead-session'},rewritten:false},...change});

// 2026-12-25: 主担当が動いて問いを公開したのに、台帳の行だけ「下書き」のままで回答もコピーもできなかった。
for(const phase of [PHASE.STARTED,PHASE.RUNNING])test('台帳が下書きでも、主担当が起動済みなら答えられる: '+phase,()=>{
  assert.deepEqual(answerability(args(phase)),{ok:true});
});
for(const phase of [PHASE.RESERVED,PHASE.WORKSPACE,PHASE.CANCEL,null])test('下書きで起動が済んでいなければ断る: '+phase,()=>{
  assert.equal(answerability(args(phase)).code,'task_inactive');
});
test('下書きでも、主担当の照合と完了の判定は緩めない',()=>{
  assert.equal(answerability(args(PHASE.STARTED,{herdr:{ok:true,workspaces:[],agents:[]}})).code,'lead_missing');
  assert.equal(answerability(args(PHASE.STARTED,{row:{id:'DEMO-101',ledgerStateRaw:STATE.DONE,workspace:'wD1'}})).code,'task_inactive');
});
test('pane への送信も同じ条件にする',()=>{
  const pane=phase=>paneSendEligibility({...args(phase),ledgerReady:true,record:{open:{session:'lead-session'}},
    ask:{number:1,protocol:2,state:'waiting',openId:'11111111-1111-4111-8111-111111111111',paneOnly:true,stale:false,rewritten:false}});
  assert.equal(pane(PHASE.STARTED).ok,true);
  assert.equal(pane(PHASE.RESERVED).code,'task_inactive');
});
// 会話の ID が取れない pane でも主担当と認めるので、取り違えの害が大きいコマンドの実行は下書きのうちは断る。
test('作業コマンドの実行は、下書きのうちは起動済みでも断る',()=>{
  assert.equal(workRunEligibility({...args(PHASE.STARTED),ledgerReady:true}).code,'task_inactive');
});
