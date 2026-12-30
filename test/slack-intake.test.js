import test from 'node:test';
import assert from 'node:assert/strict';
import {record,source,now,at} from './slack-fixture.js';
import {fixtureDirectory} from './helpers.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {readCheckExtras} from '../src/check/read-extras.js';
import {join} from 'node:path';

const {id,url}=record(),me=record({needs:'me',reacted:true}),task='DEMO-101';
const triage=mark=>({ok:true,marks:new Map(mark?[[id,{at,...mark}]]:[])});
const events={ok:true,batches:[],seen:new Map()},archive={ok:true};
const build=async extra=>{
 const {buildSlackIntake}=await import('../src/judge/slack-intake.js');
 return buildSlackIntake({source:source([me]),now,triage:triage(),events,archive,seen:null,...extra});
};
test('関連なしの本人・グループ、最終投稿から24時間以内だけを含める',async()=>{
 const ago=ms=>new Date(+now-ms).toISOString();
 const records=[me,record({id:'group',needs:'group',related:[],postedAt:ago(86400001),postedUntil:ago(86400000),count:2}),
  {...me,postedAt:ago(86400001)},...['other','fyi',null].map(needs=>record({needs}))];
 const result=await build({source:source(records)});
 assert.deepEqual(result.items.map(i=>[i.id,i.stage]),[[id,'received'],['group','received']]);
 assert.equal(result.oldestPendingAt,ago(86400000));
 assert.equal((await build({limits:{slackWindowMs:1}})).pending,0);
});
test('51件目だけが5分超でも全件で集計し、処理済みが最新でも未処理を優先',async()=>{
 const records=Array.from({length:50},(_,i)=>({...me,id:String(i),postedAt:new Date(+now-1000).toISOString()}));
 const result=await build({source:source([...records,me,{...me,id:'latest',postedAt:now.toISOString(),replied:true}])});
 assert.equal(result.pending,51);assert.equal(result.oldestPendingAt,at);assert.equal(result.latest.stage,'replied');
 assert.equal(result.counts.received,51);assert.equal(result.omitted,2);assert.equal(result.items.length,50);
 assert.ok(result.items.every(i=>i.stage==='received'&&i.id!==id));
});
test('見た、返事不要の原文、依頼、返信の順に優先し、別の印の日時は流用しない',async()=>{
 const seen=new Map([[id,at]]),reason='DEMO-101 に渡した';
 assert.equal((await build({seen})).items[0].stage,'seen');
 const base={seen,triage:triage({kind:'no-reply',reason})};
 const no=(await build(base)).items[0];assert.equal(no.stage,'no-reply');assert.equal(no.reason,reason);
 const report={state:'done',at,request:3,text:'あ'.repeat(210)};
 const tasks=[{id:task,briefText:'## 依頼 3（2026-12-01 20:00）\n'+url,currentRequest:5,reports:[{...report,state:'working'},report,{...report,state:'note'},{...report,request:5,state:'working'}]}];
 const routed={...base,tasks,archive:{ok:true,slackUnreadable:['DEMO-102'],slackRoutes:[{id,task:'DEMO-100',request:null,at}]}};
 const result=await build(routed),i=result.items[0];
 assert.equal(result.partial,true);assert.equal(i.stage,'routed');assert.equal(i.stageAt,at);
 assert.deepEqual(i.routes,[{task,title:null,request:3,current:5,archived:false,report:{state:'done',at,text:'あ'.repeat(200)}},{task:'DEMO-100',title:null,archived:true,current:null,report:null,request:null}]);
 const reply=(await build({...routed,source:source([{...me,replied:true}])})).items[0];
 assert.equal(reply.stage,'replied');assert.equal(reply.stageAt,null);
 assert.equal((await build({...routed,triage:triage({kind:'replied'})})).items[0].stageAt,at);
});
test('札の照合、破損と取り下げは未処理、依頼があれば回した',async()=>{
 const base={triage:triage({kind:'ask',ask:1,openId:'a'}),seen:new Map([[id,at]])};
 for(const [extra,state] of [[null,'missing'],[{error:true},'missing'],[{ambiguous:true},'missing'],[{open:{}},'missing'],[{},'waiting'],[{answer:{}},'answered'],[{answer:{withdrawn:true}},'withdrawn']]){
  const result=await build({...base,cosRecords:extra?[{number:1,open:{openId:'a'},...extra}]:[]});
  assert.deepEqual(result.items[0].ask,{number:1,state});assert.equal(result.pending,['missing','withdrawn'].includes(state)?1:0);
 }
 assert.equal((await build({...base,cosRecords:[{number:1,open:{openId:'a'}}],cosBrokenAsks:[1]})).pending,1);
 assert.equal((await build({...base,tasks:[{id:task,stateText:url}]})).items[0].stage,'routed');
});
test('同一鍵の控えは片方だけ確認しても確認済み、別の未確認鍵があれば渡した',async()=>{
 const watch='slack-mention-watch',report={seq:1,text:url,state:'done',at},key='report:'+watch+':1:'+at;
 const tasks=[{id:watch,reports:[report],reportText:url}],seen=new Map(),batches=[];
 const stage=async()=>{const {stage,stageAt}=(await build({tasks,events:{ok:true,batches,seen}})).items[0];return [stage,stageAt];};
 assert.deepEqual(await stage(),['received',at]);
 batches.push({keys:[key],emittedAt:now.toISOString()},{keys:[key],emittedAt:at});
 assert.deepEqual(await stage(),['woken',at]);
 seen.set(key,+now);assert.deepEqual(await stage(),['unrecorded',now.toISOString()]);
 tasks[0].reports.push({...report,seq:2,text:id.split(':')[1].replace('.','')});
 batches[0].keys.push('report:'+watch+':2:'+at);
 assert.deepEqual(await stage(),['woken',now.toISOString()]);
});
test('feed 不在と読み取り失敗を区別',async()=>{
 for(const source of [null,{kind:'missing'}])assert.equal(await build({source}),null);
 assert.deepEqual(await build({source:{kind:'error',reason:'失敗'}}),{ok:false,reason:'失敗'});
 for(const key of ['archive','events','triage'])for(const value of [null,{ok:false}])assert.deepEqual(await build({[key]:value}),{ok:false,reason:'CoS の記録を読めません'});
});
test('ボードは関連なしでも次の取得で表示し、依頼書だけで報告まで出す',async t=>{
 const {root}=await fixtureDirectory(t),sources=await readSources({cosRoot:root,herdr:{list:async()=>({ok:true,stdout:'[]'})}});
 const check={extras:await readCheckExtras({cosRoot:root,stateDir:join(root,'state')})};
 sources.slackFeed=source([me]);
 assert.equal(buildBoard(sources,now).slackIntake,null);
 assert.equal(buildBoard(sources,now,{check}).slackIntake.pending,1);
 sources.tasks[task].brief={kind:'text',text:'## 依頼 3\n'+url};
 sources.tasks[task].report={kind:'text',text:'1\t'+at+'\t3\tdone\twD1:p1\t完了\n'};
 const item=buildBoard(sources,now,{check}).slackIntake.items[0];
 assert.equal(item.stage,'routed');assert.equal(item.routes[0].report.text,'完了');assert.ok(item.routes[0].title);
});
