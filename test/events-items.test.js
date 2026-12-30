import test from 'node:test';
import assert from 'node:assert/strict';
const module=await import('../src/watch/items.js').catch(()=>null);
const now=Date.parse('2026-11-30T00:01:00Z');
const snapshot=()=>({rows:[{id:'DEMO-101',workspace:'wD1'}],tasks:{'DEMO-101':{asks:[],records:[],report:{kind:'text',text:''},lead:'lead-session',heartbeat:null}},herdr:{workspaces:[{workspace_id:'wD1'}],agents:[]}});
const run=(s,t=now,seen)=>{assert.ok(module,'items module');return module.items(s,t,seen);};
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
test('確認済みの区切り以降に続くneed-externalを3件とも出す',()=>{
 const s=snapshot();s.tasks['DEMO-101'].report.text=report('done','確認済み',1)+report('need-external','外部待ちA',2)+report('need-external','外部待ちB',3)+report('need-external','外部待ちC',4);
 const seen=new Set(['report:DEMO-101:1:2026-11-30T00:00:00.000Z']);
 assert.deepEqual(run(s,now,seen),[
  {kind:'report',key:'report:DEMO-101:2:2026-11-30T00:00:00.000Z',line:'report\tDEMO-101\t2\t2\tneed-external\t外部待ちA'},
  {kind:'report',key:'report:DEMO-101:3:2026-11-30T00:00:00.000Z',line:'report\tDEMO-101\t3\t2\tneed-external\t外部待ちB'},
  {kind:'report',key:'report:DEMO-101:4:2026-11-30T00:00:00.000Z',line:'report\tDEMO-101\t4\t2\tneed-external\t外部待ちC'},
 ]);
});
test('確認済みの区切り以降はdoneのあとにworkingがあってもdoneを出す',()=>{
 const s=snapshot();s.tasks['DEMO-101'].report.text=report('need-user','確認済み',1)+report('done','完了',2)+report('working','次の作業',3);
 assert.deepEqual(run(s,now,new Map([['report:DEMO-101:1:2026-11-30T00:00:00.000Z',{}]])).map(i=>i.line),['report\tDEMO-101\t2\t2\tdone\t完了']);
});
test('最大の確認済みseq以前とworking・noteを除き、未完の行は区切りにしない',()=>{
 const s=snapshot();s.tasks['DEMO-101'].report.text=report('need-external','過去',1)+report('done','確認済み',2)+report('need-user','過去の未確認',3)+report('working','確認済みの作業',4)+report('need-user','確認待ち',5)+report('working','作業',6)+report('note','注記',7)+report('done','書き込み中',8).trimEnd();
 const seen=new Set([4,2,7,8].map(seq=>`report:DEMO-101:${seq}:2026-11-30T00:00:00.000Z`));
 assert.deepEqual(run(s,now,seen).map(i=>i.line),['report\tDEMO-101\t5\t2\tneed-user\t確認待ち']);
});
test('書き直しで確認済みキーが消えたら最後のnote以外の1件だけを出す',()=>{
 const s=snapshot();s.tasks['DEMO-101'].report.text=report('need-external','過去',1)+report('done','新しい完了',2)+report('note','注記',3);
 const seen=new Set(['report:DEMO-101:2:2026-11-29T00:00:00.000Z','report:DEMO-101:9:2026-11-30T00:00:00.000Z']);
 assert.deepEqual(run(s,now,seen).map(i=>i.line),['report\tDEMO-101\t2\t2\tdone\t新しい完了']);
});
test('別タスクの確認済みキーは区切りにしない',()=>{
 const s=snapshot();s.tasks['DEMO-101'].report.text=report('done','過去',1)+report('need-external','途中',2)+report('need-user','最後',3);
 assert.deepEqual(run(s,now,new Set(['report:DEMO-102:1:2026-11-30T00:00:00.000Z'])).map(i=>i.line),['report\tDEMO-101\t3\t2\tneed-user\t最後']);
});
test('確認済みの区切りがあっても最後の完全行が壊れていればunreadableを出す',()=>{
 const s=snapshot();s.tasks['DEMO-101'].report.text=report('done','確認済み',1)+report('need-user','確認待ち',2)+'壊れた\n';
 assert.deepEqual(run(s,now,new Set(['report:DEMO-101:1:2026-11-30T00:00:00.000Z'])),[
  {kind:'report',key:'report:DEMO-101:3:unreadable',line:'report\tDEMO-101\t3\t-\tunreadable\t報告を解釈できません'},
 ]);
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

import {record} from './slack-fixture.js';
test('見張りの報告の permalink が一致したときだけ急ぎ',()=>{
 const s=snapshot(),{id,url}=record(),watch='slack-mention-watch';
 s.slackUrgent=new Set([id]);
 s.tasks['DEMO-101'].report.text=report('done',url);
 assert.equal(run(s)[0].urgent,undefined);
 s.rows=[{id:watch}];s.tasks[watch]=s.tasks['DEMO-101'];
 assert.equal(run(s)[0].urgent,true);
 s.tasks[watch].report.text=report('done',id);
 assert.equal(run(s)[0].urgent,undefined);
});
