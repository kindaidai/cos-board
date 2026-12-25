import test from 'node:test';import assert from 'node:assert/strict';import {join} from 'node:path';import {httpFixture,origin} from './one-tap-helpers.js';import {createPaneSendLedger} from '../src/io/pane-send-ledger.js';import {paneSendView} from '../src/answer/pane-send.js';import {paneSendText} from '../public/pane-send-text.js';
import {createPaneSendQueue} from '../src/io/pane-send-queue.js';
for(const [mode,queue] of [['answer',false],['operate',false],['operate',true],['answer',true]])test('15 remote pane-send '+mode+' queue='+queue,async t=>{const agent={name:'DEMO-101',pane_id:'wD1:p1',workspace_id:'wD1',terminal_id:'term_example',agent:'claude',agent_status:'idle',agent_session:'example-session'},ask={number:1,file:'1.md',protocol:2,state:'waiting',form:'question',choices:[],paneOnly:true,openId:'11111111-1111-4111-8111-111111111111',rewritten:false,answered:false};let ledger;const config={enabled:true,ledgerReady:true,row:{id:'DEMO-101',workspace:'wD1',ledgerStateRaw:'作業中'},state:{structureTrusted:true,workspace:'wD1',phase:'稼働',lead:{pane:agent.pane_id}},lead:agent.agent_session,herdr:{ok:true,agents:[agent]},record:{open:{session:agent.agent_session}},taskId:'DEMO-101',ask};let prompts=0;const f=await httpFixture(t,{remote:{origin,logins:['example'],mode},readBoard:async()=>({drafts:[],columns:[{cards:[{kind:'task',id:'DEMO-101',asks:[{...ask,paneSend:paneSendView({...config,attempt:ledger.entries().get(`DEMO-101:1:${ask.openId}`)})}]}]}],turns:[{key:'ask:DEMO-101:1.md',leadPaneId:agent.pane_id}]}),herdr:{list:async()=>({ok:true,stdout:JSON.stringify({result:{agents:[agent]}})}),prompt:async()=>{prompts++;return {ok:true,moved:true};}}});ledger=await createPaneSendLedger({directory:join(f.directory,'pane-sends')});f.answers.paneSends=ledger;if(queue){
 agent.agent_status='working';
 f.answers.paneQueue=await createPaneSendQueue({directory:join(f.directory,'queue')});
}
const cookie=await f.pair(),view=paneSendView(config),r=await f.post('/api/pane-send',{taskId:'DEMO-101',ask:1,token:view.token,choice:null,note:'example',text:paneSendText({...ask,choice:null,note:'example'})},{Cookie:cookie},true);if(queue){
 assert.equal(r.status,mode==='operate'?202:403);
 const cancel=await f.post('/api/pane-send-cancel',{taskId:agent.name,ask:1,token:view.token,queueId:r.json().queueId},{Cookie:cookie},true);
 assert.equal(cancel.status,mode==='operate'?200:403);
 if(mode==='operate'){
  assert.match(f.logs.at(-2),/queued via=remote$/);
  assert.match(f.logs.at(-1),/cancelled via=remote$/);
 }
 return;
}
assert.equal(r.status,mode==='operate'?200:403);assert.equal(prompts,mode==='operate'?1:0);if(mode==='operate')assert.match(f.logs.at(-1),/ via=remote$/);});
