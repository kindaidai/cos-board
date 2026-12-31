import test from 'node:test';
import assert from 'node:assert/strict';

import {foldLog,makeAdd} from '../src/waits/log.js';
import {judge} from '../src/waits/judge.js';

const now=Date.parse('2026-01-04T12:00Z'),old=now-72*3600000,at=new Date(old).toISOString();
const url='https://github.com/acme/app/pull/12',id='w-12345678';
const task={id:'task-a',prs:[],repos:[],reports:[]};
const pr={kind:'pr',url,expect:'review',since:at};
const fact={okAt:now,mine:true,state:'OPEN',activity:old,review:0,requests:0};
test('未取得の Slack は登録から 7 時間でも seal から 3 時間は不明の集計を待つ',()=>{
 const sealed=now-5*60000;
 const wait=makeAdd({kind:'slack-reply',url:'https://example.slack.com/archives/C1/p1700000000000100',
  task:task.id,what:'返信',then:'確認'},id,new Date(now-7*3600000).toISOString());
 const seal={v:1,op:'seal',task:task.id,at:new Date(sealed).toISOString(),carried:[]};
 const log=foldLog([wait,seal].map(e=>JSON.stringify(e)).join('\n'));
 assert.deepEqual(log.errors,[]);
 const config={slack:{enabled:true,keychainService:'test'}};
 const unknown=time=>judge({now:time,log,config}).rows.some(r=>r.id==='waits-unknown');
 assert.equal(unknown(now),false);
 assert.equal(unknown(sealed+3*3600000),true);
});
function run(fields,patch={},tasks=[],extra={}){
 const w=fields && makeAdd({what:'確認',then:'進む',...fields},id,at);
 const log=foldLog(w?JSON.stringify(w):'');
 return judge({now,log,tasks,config:{owners:['acme']},facts:{started:now,prs:{[url]:{...fact,...patch}}},...extra}).rows;
}
test('担当が閉じると起きる。先送り後に起きたマージはすぐ出す',()=>{
 const w={kind:'manual',task:task.id};
 assert.deepEqual(run(w,{mine:false},[task]),[]);
 assert.equal(run(w,{mine:false})[0].kind,'wait-stale');
 assert.equal(run({kind:'datetime',due:at},{mine:false})[0].kind,'wait-met');
 const log=foldLog([makeAdd({...pr,expect:'merged',what:'a',then:'b'},id,at),
  {v:1,id,op:'snooze',at:'2026-01-03T12:00:00Z',until:'2026-01-10T12:00:00Z'}].map(x=>JSON.stringify(x)).join('\n'));
 const merged=merged=>run(null,{merged,state:'MERGED'},[],{log});
 assert.equal(merged(old).length,0);
 assert.equal(merged(now)[0].kind,'wait-met');
});
test('古いレビューは無視し、チームと draft は対象外。自分のレビュー待ちの達成は静かに扱う',()=>{
 assert.equal(run(pr,{review:old-1})[0].kind,'pr-no-reviewer');
 for(const patch of [{requests:1},{draft:true}])assert.deepEqual(run(pr,patch).map(r=>r.kind),['wait-stale']);
 assert.deepEqual(run(pr,{review:now,activity:now}),[]);
 assert.match(run({...pr,since:null},{review:old-1,mine:false})[0].message,/頼んだ時刻が不明/);
 assert.match(run(pr,{state:'CLOSED',closed:now})[0].message,/閉じられた/);
});
test('自分の PR のレビュー待ちが開いたままでも、達成後 72 時間動きがなければ pr-idle を出す',()=>{
 const wait={...pr,since:'2026-01-01T11:00:00Z'};
 assert.deepEqual(run(wait,{review:old}).map(r=>r.kind),['pr-idle']);
 assert.deepEqual(run(wait,{review:0,requests:1}).map(r=>r.kind),['wait-stale']);
});
test('自分の PR のレビュー待ちはレビューの有無にかかわらずマージで通知する',()=>{
 for(const review of [0,now-1000]){
  const rows=run(pr,{state:'MERGED',merged:now,review});
  assert.deepEqual(rows.map(r=>[r.kind,r.id,r.time]),[['wait-met',id,now]]);
  assert.match(rows[0].message,/マージ/);
 }
});
test('3 種の担当、候補、別 org と人の活動',()=>{
 const idle=t=>run(null,{},[{...task,...t}]);
 assert.match(idle({brief:'#12'})[0].message,/名前が出てくる担当.*task-a/);
 assert.equal(idle({prs:['app#12']}).length,0);
 assert.equal(idle({repos:['acme/app'],reports:[{text:url}]}).length,0);
 assert.equal(idle({repos:['other/app'],reports:[{text:url}]})[0].kind,'pr-idle');
 assert.equal(idle({repos:['app'],reports:[{text:url,state:'note'}]}).length,1);
 const log=foldLog(JSON.stringify({v:1,at,op:'assign',id:'acme/app#12',task:task.id}));
 assert.deepEqual(run(null,{},[task],{log}),[]);
 assert.deepEqual(run(null,{activity:old+1}),[]);
});
test('古い控え・失敗は不明、未反映と反映済みを区別',()=>{
 for(const patch of [{okAt:old},{error:'失敗'}])assert.match(run(pr,patch).find(r=>r.id===id).message,/不明/);
 const release={...pr,expect:'released'};
 assert.equal(run(release,{state:'MERGED',released:now})[0].kind,'wait-met');
 assert.equal(run(release,{state:'MERGED',compare:{okAt:now}})[0].kind,'wait-stale');
});
test('Slack 親と依頼時刻は別。自分と対象外の人は除く',()=>{
 const w={kind:'slack-reply',url:'https://example.slack.com/archives/C1/p1700000000000100?thread_ts=1699999999.000000',from:['U2']};
 const config={slack:{enabled:true,selfUserId:'U1',keychainService:'test'}};
 const result=messages=>run(w,{},[],{config,facts:{started:now,threads:{'C1:1699999999.000000':{okAt:now,messages}}}})[0];
 assert.equal(result([{user:'U2',ts:'1700000000.000100'},{user:'U3',ts:'1700000001.000000'}]).kind,'wait-stale');
 assert.equal(result([{user:'U2',ts:'1700000000.000101'}]).kind,'wait-met');
});

test('同名の別 org を名前だけで決めず、設定の別名を優先する',()=>{
 const other=url.replace('acme','other');
 const facts={started:now,prs:{[url]:fact,[other]:fact}};
 const tasks=[{...task,prs:['app#12']}];
 const config={owners:['acme','other']};
 assert.equal(run(null,{},tasks,{facts,config}).length,2);
 config.repoAliases={app:'acme/app'};
 assert.deepEqual(run(null,{},tasks,{facts,config}).map(r=>r.id),['other/app#12']);
});
test('未取得の範囲を含む Slack 待ちは不明、自分の発言は数えない',()=>{
 const w={kind:'slack-reply',url:'https://example.slack.com/archives/C1/p1700000000000100'};
 const config={slack:{enabled:true,selfUserId:'U1',keychainService:'test'}};
 const f={okAt:now,oldest:'1700000010.000000',messages:[]};
 const facts={started:now,threads:{'C1:1700000000.000100':f}};
 assert.match(run(w,{},[],{config,facts})[0].message,/不明/);
 f.oldest='1700000000.000100';
 f.messages=[{user:'U1',ts:'1700000100.000000'}];
 assert.equal(run(w,{},[],{config,facts})[0].kind,'wait-stale');
});
test('Slack は依頼からちょうど 72 時間で 1 行、進行中は眠る',()=>{
 const w={kind:'slack-reply',task:'task-a',since:at,url:'https://example.slack.com/archives/C1/p1700000000000100'};
 const config={slack:{enabled:true,selfUserId:'U1',keychainService:'test'}};
 const facts={started:now,threads:{'C1:1700000000.000100':{okAt:now,messages:[]}}};
 assert.deepEqual(run(w,{},[task],{config,facts}),[]);
 assert.deepEqual(run(w,{},[],{config,facts,now:now-1}),[]);
 assert.deepEqual(run(w,{},[],{config,facts}).map(r=>r.kind),['wait-stale']);
});

test('Slack の古い控えに対してエラーに移っても不明の期間は途切れない',()=>{
 const w={kind:'slack-reply',url:'https://example.slack.com/archives/C1/p1700000000000100'};
 const config={slack:{enabled:true,selfUserId:'U1',keychainService:'test'}};
 const facts={started:now,threads:{'C1:1700000000.000100':{okAt:old,error:'失敗',failedAt:now}}};
 assert.ok(run(w,{},[],{config,facts}).some(r=>r.id==='waits-unknown'));
});
