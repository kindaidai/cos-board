import test from 'node:test';
import assert from 'node:assert/strict';
const module=await import('../src/watch/items.js').catch(()=>null);
const now=Date.parse('2026-11-30T00:01:00Z');
const snapshot=()=>({rows:[{id:'DEMO-101',workspace:'wD1'}],tasks:{'DEMO-101':{asks:[],records:[],report:{kind:'text',text:''},lead:'lead-session',heartbeat:null}},herdr:{workspaces:[{workspace_id:'wD1'}],agents:[]}});
const run=(s,t=now)=>{assert.ok(module,'items module');return module.items(s,t);};
const report=(state='need-user',body='ask/1 を見て',seq=1)=>`${seq}\t2026-11-30T00:00:00Z\t2\t${state}\twD1:p1\t${body}\n`;
test('6種類を順に出し、need-userがaskを指しても抑止しない',()=>{
 const s=snapshot(),task=s.tasks['DEMO-101'];task.asks=[{number:1,protocol:2,state:'waiting',openId:'open',title:'問\t題'},{number:2,protocol:1,state:'error',error:'壊れ\nた'}];task.report.text=report();
 task.records=[{number:3,answer:{answerId:'answer-id',at:'2026-11-30T00:00:15Z',by:'board'},ack:null,applied:null}];s.herdr={workspaces:[],agents:[{workspace_id:'wD1',pane_id:'wD1:p1',agent_status:'blocked',state_change_seq:4}]};
 assert.deepEqual(run(s),[
  {kind:'ask',key:'ask:DEMO-101:1:open',line:'ask\tDEMO-101\t1\t2\t問 題'},
  {kind:'ask-error',key:'ask-error:DEMO-101:2:壊れ た',line:'ask-error\tDEMO-101\t2\t壊れ た'},
  {kind:'report',key:'report:DEMO-101:1:2026-11-30T00:00:00.000Z',line:'report\tDEMO-101\t1\t2\tneed-user\task/1 を見て'},
  {kind:'blocked',key:'blocked:DEMO-101:wD1:p1:4',line:'blocked\tDEMO-101\twD1\twD1:p1\t4'},
  {kind:'closed',key:'closed:DEMO-101:wD1',line:'closed\tDEMO-101\twD1'},
  {kind:'answer',key:'answer:DEMO-101:3:answer-id',line:'answer\tDEMO-101\t3\tanswer-id\tnone'},
 ]);
});
test('旧方式の問いはmtimeを鍵にし、解決済みを出さない',()=>{
 const s=snapshot();s.tasks['DEMO-101'].asks=[{number:1,protocol:1,state:'waiting',since:'mtime',title:'旧式'},{number:2,state:'applied',title:'済み'}];assert.equal(run(s)[0].key,'ask:DEMO-101:1:mtime');assert.equal(run(s).length,1);
});
test('最後の完全な報告だけを使い、workingとnoteだけなら出さない',()=>{
 const s=snapshot(),task=s.tasks['DEMO-101'];task.report.text=report('done')+report('working','作業',2);assert.deepEqual(run(s),[]);
 task.report.text=report('note');assert.deepEqual(run(s),[]);task.report.text=report('done')+report('working').trimEnd();assert.equal(run(s)[0].line.split('\t')[4],'done');
 task.report.text=report('done')+'壊れた\n';assert.equal(run(s)[0].key,'report:DEMO-101:2:unreadable');assert.match(run(s)[0].line,/\t-\tunreadable\t/);
 task.report.text=report('need-external','外部\x1b待ち');assert.ok(run(s)[0].line.endsWith('外部 待ち'));
});
test('answerは45秒後から、ack済みは出さず、heartbeatを表示する',()=>{
 const s=snapshot(),task=s.tasks['DEMO-101'];task.records=[{number:1,answer:{answerId:'a',at:'2026-11-30T00:00:15Z'}}];assert.deepEqual(run(s,now-1),[]);assert.ok(run(s)[0].line.endsWith('none'));
 task.heartbeat={session:'lead-session',at:new Date(now-1000).toISOString()};assert.ok(run(s)[0].line.endsWith('alive'));task.records[0].ack={};assert.deepEqual(run(s),[]);
});
test('一覧なしではblockedとclosedを出さない、タスク外のpaneは無視する',()=>{
 const s=snapshot();s.herdr=null;assert.deepEqual(run(s),[]);s.herdr={workspaces:[{workspace_id:'wD1'}],agents:[{workspace_id:'wOther',agent_status:'blocked'}]};assert.deepEqual(run(s),[]);
});


test('主担当のpaneがworkingの間はanswerを抑止し、一覧不明なら出す',()=>{
 const s=snapshot();s.tasks['DEMO-101'].records=[{number:1,open:{session:'lead-session'},answer:{answerId:'a',at:'2026-11-30T00:00:00Z'}}];
 s.herdr.agents=[{name:'DEMO-101',workspace_id:'wD1',pane_id:'wD1:p1',agent_status:'working'}];s.tasks['DEMO-101'].leadPane='wD1:p1';assert.deepEqual(run(s),[]);
 s.herdr=null;assert.equal(run(s)[0].kind,'answer');
});

for(const [name,row] of [
 ['下書き',{ledgerStateRaw:'下書き',workspace:'wD1'}],
 ['未作成',{ledgerStateRaw:'作業中',workspace:'（未作成）'}],
 ['不正なworkspace',{ledgerStateRaw:'完了',workspace:'wD1:p1'}],
])test(`${name}ではclosedとblockedを出さず、問いと報告は残す`,()=>{
 const s=snapshot();Object.assign(s.rows[0],row);
 s.herdr={workspaces:[],agents:[{workspace_id:row.workspace,pane_id:'wD1:p1',agent_status:'blocked',state_change_seq:1}]};
 s.tasks['DEMO-101'].asks=[{number:1,protocol:2,state:'waiting',openId:'o',title:'確認'}];s.tasks['DEMO-101'].report.text=report();
 assert.deepEqual(run(s).map(i=>i.kind),['ask','report']);
});
