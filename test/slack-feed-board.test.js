import test from 'node:test';import assert from 'node:assert/strict';import {readSources} from '../src/io/read-sources.js';import {buildBoard} from '../src/judge/build-board.js';import * as contract from '../src/contract.js';import {fixtureDirectory} from './helpers.js';import {at,now,record,source,item,feed} from './slack-fixture.js';
const mod=await import('../src/judge/slack-feed.js').catch(()=>null);const build=(extra={})=>{assert.ok(mod,'buildSlackFeed が必要');return mod.buildSlackFeed({source:source(),seen:new Map(),titles:new Map(),markBlocked:null,now,...extra});};
test('Slack handles replies reactions seen and JST boundary, keeps old unhandled, sorts by latest post and id',()=>{
 const records=[record({id:'a',postedAt:'2026-11-30T14:59:59Z'}),record({id:'b',replied:true,postedAt:'2026-11-30T14:59:59Z'}),record({id:'c',reacted:true,postedAt:'2026-11-30T15:00:00Z'}),record({id:'d'}),record({id:'e',postedUntil:'2026-12-01T02:00:00Z'})];
 const result=build({source:source(records),seen:new Map([['d',at]])});assert.deepEqual(result.items.map(x=>x.id),['e','a','d','c']);assert.equal(result.items.find(x=>x.id==='d').seen,true);assert.equal(build({source:source(records),now:new Date('2026-12-01T15:00:00Z')}).items.some(x=>x.handled),false);
});
test('Slack limits items, resolves titles and limits reasons to newest rows and failed files',()=>{
 const result=build({source:source(Array.from({length:53},(_,i)=>record({id:`a${String(i).padStart(2,'0')}`,related:['DEMO-101','DEMO-102']})),{fileProblems:[{file:'2026-11-29.jsonl',reason:'大きすぎます'}],errors:[{file:'2026-11-30.jsonl',line:2,message:'JSON が不正'},...Array.from({length:7},(_,i)=>({file:'2026-12-01.jsonl',line:i+1,message:'v が不正'}))]}),titles:new Map([['DEMO-101','実装']])});assert.equal(result.items.length,50);assert.equal(result.omitted,3);assert.deepEqual(result.items[0].related,[{id:'DEMO-101',title:'実装'},{id:'DEMO-102',title:null}]);assert.equal(result.problemCount,9);assert.equal(result.problems.length,5);assert.match(result.problems[0],/2026-11-29.jsonl/);assert.match(result.problems[1],/2026-12-01.jsonl 1 行/);
});
test('Slack missing/error sources and write blocking reasons',()=>{assert.equal(build({source:undefined}),null);assert.equal(build({source:{kind:'missing'}}),null);assert.deepEqual(build({source:{kind:'error',reason:'読めません'}}),{ok:false,reason:'読めません'});for(const markBlocked of [null,'answers-off','state-dir'])assert.equal(build({markBlocked}).canMark,markBlocked===null);});
const violations={handled:f=>{f.items[0].handled=true;},duplicate:f=>{f.items.push(item());},limit:f=>{f.items=Array.from({length:51},(_,i)=>item({id:`a${i}`}));},order:f=>{f.items=[item({id:'a',seen:true,handled:true}),item({id:'b'})];},url:f=>{f.items[0].url='http://example.slack.com/a';},group:f=>{f.items[0].to='group';},problems:f=>{f.problems=['理由'];},tooManyProblems:f=>{f.problemCount=6;f.problems=Array(6).fill('理由');},canMark:f=>{f.markBlocked='state-dir';},shape:f=>{f.items[0].count='1';},related:f=>{f.items[0].related=[{id:'bad/id',title:null}];},time:f=>{f.items[0].updatedAt='2026-02-30T00:00:00Z';}};
for(const [name,mutate] of Object.entries(violations))test(`Slack contract detects ${name}`,()=>{assert.equal(typeof contract.validateSlackFeed,'function');const value=feed();assert.deepEqual(contract.validateSlackFeed(value),[]);mutate(value);assert.ok(contract.validateSlackFeed(value).length);});
test('Slack integration always supplies null and isolates broken feed from task columns',async t=>{
 const f=await fixtureDirectory(t),herdr={list:async()=>({ok:true,stdout:'[]'})};const sources=await readSources({cosRoot:f.root,herdr});const board=buildBoard(sources,now);assert.equal(board.slack,null);const bad=buildBoard({...sources,slackFeed:source([record({url:'javascript:bad',related:['DEMO-101']})])},now);assert.deepEqual(bad.slack,{ok:false,reason:'Slack の記録を処理できません'});assert.deepEqual(bad.columns,board.columns);
 const throws=buildBoard({...sources,slackFeed:{kind:'list',get records(){throw Error('秘密');}}},now);assert.equal(throws.slack.ok,false);assert.deepEqual(throws.columns,board.columns);for(const [slackSeen,answerEnabled,expected] of [[null,true,'state-dir'],[new Map(),false,'answers-off'],[new Map(),true,null]])assert.equal(buildBoard({...sources,slackFeed:source([record()])},now,{slackSeen,answerEnabled}).slack.markBlocked,expected);
});

for(const [name,extra,seenAt,visible] of [
 ['今日見た前日の件',{},'2026-11-30T15:00:00Z',true],
 ['前日に見た前日の件',{},'2026-11-30T14:59:59Z',false],
 ['前日の返信済みの件',{replied:true},null,false],
 ['前日のリアクション済みの件',{reacted:true},null,false],
])test(`Slack seen day: ${name}`,()=>{
 const value=record({postedAt:'2026-11-30T14:00:00Z',...extra}),seen=seenAt?new Map([[value.id,seenAt]]):new Map();const result=build({source:source([value]),seen});assert.equal(result.items.length,visible?1:0);if(visible){assert.equal(result.items[0].seen,true);assert.equal(result.items[0].handled,true);}
});
test('Slack keeps today posts regardless of seen date and uses last post of a group',()=>{
 const records=[record({id:'today'}),record({id:'group',postedAt:'2026-11-30T14:00:00Z',postedUntil:'2026-11-30T15:00:00Z',count:2,replied:true})];const result=build({source:source(records),seen:new Map([['today','2026-11-30T14:59:59Z']])});assert.deepEqual(result.items.map(x=>x.id),['today','group']);
});
test('Slack previous-day seen item remains until JST midnight and undo restores unhandled',()=>{
 const value=record({postedAt:'2026-11-30T14:00:00Z'}),input={source:source([value]),seen:new Map([[value.id,'2026-12-01T14:59:59Z']])};assert.equal(build({...input,now:new Date('2026-12-01T14:59:59Z')}).items.length,1);assert.equal(build({...input,now:new Date('2026-12-01T15:00:00Z')}).items.length,0);const undone=build({...input,seen:new Map(),now:new Date('2026-12-01T15:00:00Z')});assert.equal(undone.items.length,1);assert.equal(undone.items[0].handled,false);
});

test('Slack needs partitions pending reference and handled with handled taking priority',()=>{
 const records=[record({id:'other',needs:'other'}),record({id:'done',needs:'fyi',replied:true}),record({id:'unknown',needs:'unknown'}),record({id:'fyi',needs:'fyi'}),record({id:'me',needs:'me'}),record({id:'group',needs:'group'}),record({id:'legacy'}),record({id:'reacted',needs:'other',reacted:true}),record({id:'seen',needs:'other'})];
 const result=build({source:source(records),seen:new Map([['seen',at]])});assert.deepEqual(result.items.map(x=>x.id),['group','legacy','me','unknown','fyi','other','done','reacted','seen']);assert.deepEqual(result.items.map(x=>x.reference),[false,false,false,false,true,true,false,false,false]);assert.deepEqual(contract.validateSlackFeed(result),[]);
});
test('Slack reference uses JST last-post day and seen items move to done until midnight',()=>{
 const records=[record({id:'old',needs:'other',postedAt:'2026-11-30T14:59:59Z'}),record({id:'boundary',needs:'fyi',postedAt:'2026-11-30T15:00:00Z'}),record({id:'group',needs:'other',postedAt:'2026-11-30T14:00:00Z',postedUntil:'2026-11-30T15:00:00Z'}),record({id:'seen',needs:'other',postedAt:'2026-11-30T14:00:00Z'})],seen=new Map([['seen','2026-11-30T15:00:00Z']]);
 const result=build({source:source(records),seen});assert.deepEqual(result.items.map(x=>x.id),['boundary','group','seen']);assert.equal(result.items[2].handled,true);assert.equal(result.items[2].reference,false);assert.deepEqual(build({source:source(records),seen,now:new Date('2026-12-01T15:00:00Z')}).items,[]);
});
test('Slack ranks sections before applying the shared limit and sorts newest first within each',()=>{
 const records=[record({id:'done',needs:'other',replied:true,postedAt:'2026-12-01T02:00:00Z'}),record({id:'ref-old',needs:'other'}),record({id:'ref-new',needs:'fyi',postedAt:'2026-12-01T02:00:00Z'}),...Array.from({length:49},(_,i)=>record({id:`pending${String(i).padStart(2,'0')}`,postedAt:'2026-11-30T14:00:00Z'}))];
 const result=build({source:source(records)});assert.equal(result.items.length,50);assert.equal(result.omitted,2);assert.equal(result.items[0].id,'pending00');assert.equal(result.items[49].id,'ref-new');assert.deepEqual(contract.validateSlackFeed(result),[]);
});
for(const [name,items] of [
 ['false reference',[item({needs:'other'})]],['true reference',[item({reference:true})]],['handled reference',[item({needs:'fyi',reference:true,replied:true,handled:true})]],['missing reference',[(()=>{const v=item();delete v.reference;return v;})()]],
 ['reference before pending',[item({id:'ref',needs:'other',reference:true}),item({id:'pending'})]],['done before reference',[item({id:'done',replied:true,handled:true}),item({id:'ref',needs:'fyi',reference:true})]],
])test(`Slack contract rejects needs inconsistency ${name}`,()=>{assert.ok(contract.validateSlackFeed(feed(items)).length);});

test('Slack contract accepts external items with thread, assessment and summary',()=>{const value=feed();value.items[0].external=true;value.items[0].summary='本文の要約';value.items[0].assessment='見立て';assert.deepEqual(contract.validateSlackFeed(value),[]);});
