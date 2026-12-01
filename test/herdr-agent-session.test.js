import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHerdr} from '../src/parse/herdr.js';
import {leadAgent} from '../src/judge/lead-agent.js';

const list=agentSession=>JSON.stringify({result:{agents:[{agent:'claude',agent_status:'idle',name:'DEMO-101',pane_id:'wD1:p1',workspace_id:'wD1',...(agentSession===undefined?{}:{agent_session:agentSession})}]}});
const session=value=>({agent:'claude',kind:'id',source:'herdr:claude',value});

test('Herdr の会話の ID（kind id の物）は値の文字列にそろえる',()=>{
  assert.equal(parseHerdr(list(session('session-1')),'agents').value[0].agent_session,'session-1');
});
test('文字列の会話の ID はそのまま、無い・読めない形は null にする',()=>{
  assert.equal(parseHerdr(list('session-1'),'agents').value[0].agent_session,'session-1');
  assert.equal(parseHerdr(list(undefined),'agents').value[0].agent_session,null);
  for(const bad of [null,'',{kind:'path',value:'/tmp/x.jsonl'},{kind:'id',value:''},{kind:'id'},42])
    assert.equal(parseHerdr(list(bad),'agents').value[0].agent_session,null,JSON.stringify(bad));
});
test('会話の ID が lead と同じなら主担当として選び、違えば選ばない',()=>{
  const row={id:'DEMO-101',workspace:'wD1'},state={structureTrusted:true,workspace:'wD1',lead:{pane:'wD1:p1'}};
  const herdr=value=>({ok:true,agents:parseHerdr(list(session(value)),'agents').value});
  assert.ok(leadAgent({row,state,lead:'session-1',herdr:herdr('session-1')}));
  assert.equal(leadAgent({row,state,lead:'session-1',herdr:herdr('session-2')}),null);
});
