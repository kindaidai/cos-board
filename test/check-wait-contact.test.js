import test from 'node:test';
import assert from 'node:assert/strict';
import {runChecks} from '../src/check/checks.js';

const at='2026-12-01T00:00:00Z',later='2026-12-01T01:00:00Z',now=new Date('2026-12-02T01:00:00Z');
const id='DEMO-101',base={stateTrusted:true,reportsReadable:true,reports:[]};
const peer=(id,state)=>({...base,id,reports:[{state,at:later}]});
const wait='山田さんの返事待ち DEMO-102',old=wait+' https://example.slack.com/archives/C123/p1796083200000000';
function run(text,extra={},peers=[peer('DEMO-102','done')],overrides={}){
 const currentReport={request:2,state:'need-external',text,at};
 const task={...base,id,rule:'10c',currentReport,...extra};
 const extras={watch:{ok:true,pid:null},events:{ok:true,used:false,batches:[],seen:new Map()},slackWatch:{ok:true,enabled:false},lastCheck:{ok:true,at:null},archive:{ok:true,ids:['DEMO-103'],movedAt:{'DEMO-103':later}}};
 return runChecks({tasks:[task,...peers],now,ledger:{value:{rows:[]},errors:[]},herdr:{ok:true},extras:{...extras,...overrides}});
}

test('archive/tasks の不正な名前が本文にあっても watch-dead を残す',()=>{
 const archive={ok:true,ids:['['],movedAt:{'[':later}};
 const rows=run('[確認中]',{},[],{archive,watch:{ok:true,pid:1,alive:false,startedAt:at}});
 assert.deepEqual(rows.map(row=>row.kind),['watch-dead']);
});

test('ask 一覧の読み取り失敗は参照があるときだけ人待ちの行を抑える',()=>{
 const records=Object.assign([],{errors:['読めません']});
 assert.deepEqual(run('Aさん待ち ask/1',{records}),[]);
 assert.equal(run('Aさん待ち',{records})[0].kind,'wait-unasked');
});

test('PR 情報なしでも人待ちと担当待ちを併記し、本文を出さない',()=>{
 assert.deepEqual(run(wait),[
  {kind:'wait-unasked',id,message:'依頼 2 の need-external が人を待っていますが、Slack で頼んだ形跡（permalink）が本文にありません'},
  {kind:'wait-peer',id,message:'依頼 2 の need-external が待つ担当 DEMO-102 が、報告のあとに done を書いています'},
 ]);
 assert.deepEqual(run(old)[0],{kind:'wait-overdue',id,message:'依頼 2 の人待ちは、最後に頼んでから 25 時間、催促がありません'});
 const records=[{number:1,answer:{choice:1,choiceText:'まだ待つ',at:later}}];
 assert.deepEqual(run('山田さん待ち ask/1.md',{records}),[]);
});

test('done、片付け、新しい報告の順で同種は ID 順にまとめる',()=>{
 const peers=[peer('DEMO-102','working'),peer('DEMO-105','done'),peer('DEMO-104','done')];
 const message=text=>run(text,{},peers)[0].message;
 assert.match(message('DEMO-102 DEMO-103 DEMO-105 DEMO-104'),/DEMO-104 .*done.*（ほか 3 件）$/);
 assert.match(message('DEMO-102 DEMO-103'),/DEMO-103 .*片付け.*（ほか 1 件）$/);
 assert.match(message('DEMO-102'),/25 時間、待つ担当 DEMO-102 に新しい報告/);
});

test('常駐（片付け中を含む）、中止予定、作業中の pane、下書き、未回答、現在の外部待ちでない場合は除外',()=>{
 for(const extra of [{resident:true,rule:'10i'},{resident:true},{cancel:true},{rule:'9'},{draft:true,rule:'1'},{rule:'11'},{currentReport:null},{currentReport:{state:'working',at,text:wait}}])
  for(const text of [wait,old])assert.deepEqual(run(text,extra),[]);
});
