import test from 'node:test';
import assert from 'node:assert/strict';
import {CHECK} from '../src/contract.js';
import {runChecks} from '../src/check/checks.js';
import {setup} from './answer-helpers.js';
import {mkdir,writeFile,unlink,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {readCheckExtras} from '../src/check/read-extras.js';
import {readSlackFeed} from '../src/io/read-sources.js';
const now=Date.parse('2026-12-28T00:00:00Z'),at=ms=>new Date(now-ms).toISOString(),day=86400000;
const id='C01:1798199591.421519',url='https://a.slack.com/archives/C01/p1798199591421519';
const item={id,url,needs:'me',postedAt:now-960000,lastAt:now-960000,replied:false,reacted:false,inFeed:true,summary:'秘密'};
const ask={kind:'ask',ask:1,openId:'one',url,at:at(1)},record={number:1,open:{openId:'one'}};
const answer=(choiceText,ms)=>({...record,answer:{choiceText,at:ms==null?undefined:at(ms),note:'秘密'}});
const triage=mark=>({ok:true,since:at(20*day),marks:new Map(mark?[[id,mark]]:[])});
test('通常3本文、見張りはbriefだけ、下書き・中止・cosは除外',async()=>{
 const {routedSlackIds}=await import('../src/judge/slack-open.js');
 const task={id:'a',briefText:url,stateText:url.replace('C01','C02'),reportText:url.replace('C01','C03')+'?thread_ts=1234567890.123456'};
 assert.deepEqual(routedSlackIds(task),[id,id.replace('C01','C02'),id.replace('C01','C03')]);
 assert.deepEqual(routedSlackIds({...task,id:'slack-mention-watch'}),[id]);
 for(const data of [{draft:true},{cancel:true},{id:'cos'}])assert.deepEqual(routedSlackIds({...task,...data}),[]);
});
const messages={
 A:'投稿から 16 分、担当にも札にも「返事不要」の記録にもありません ',
 B:'札 cos/ask/1 が無いか、読めないか、登録したときの札と違います ',
 C:'札 cos/ask/1 は取り下げられ、次の札も記録もありません ',
 D:'「自分で返す」（cos/ask/1）から 24 時間、返信の記録がありません。Slack を読み、返信済みなら replied を記録し、まだなら札を出し直してください ',
 E:'札 cos/ask/1 の答えから 15 分、担当の依頼書にありません ',
};
const routed=new Set([id]),self=answer('自分で返す（本人）',day+1),withdrawn={...record,answer:{withdrawn:true}},delegate=answer('担当を立てる',900001);
for(const [name,mark,cos,expected,fields={},extra={}] of [
 ['1 返信',ask,null,null,{replied:true}],['1 反応',ask,null,null,{reacted:true}],
 ['2 不要',{kind:'no-reply',reason:'秘密'},null,'quiet',{}, {routed}],['2 済',{kind:'replied'},null,'quiet'],
 ['3 担当',ask,null,null,{}, {routed}],
 ['4a 未公開',ask,null,'B'],['4a error',ask,{...record,error:'秘密'},'B'],['4a ambiguous',ask,{...record,ambiguous:true},'B'],
 ['4a 別公開',ask,{...record,open:{openId:'other'}},'B'],['4b 本文不良',ask,record,'B',{}, {brokenAsks:new Set([1])}],
 ['4c 待ち',ask,record,'quiet'],['4d 取り下げ',ask,withdrawn,'C'],['4e 不要',ask,answer('返さない：理由',1),'quiet'],
 ['4f 24時間',ask,answer('自分で返す',day),'quiet'],['4g 起点前・対象外でも追う',ask,self,'D',{needs:null,postedAt:now-21*day,lastAt:now-21*day}],
 ['4h 15分',ask,answer('',900000),null],['4i 14日',ask,delegate,'E',{lastAt:now-14*day}],
 ['4i 名前の境界',ask,answer('返さないでおく',900001),'E'],['4j 14日超',ask,delegate,null,{lastAt:now-14*day-1}],
 ['5 me',null,null,'A'],['5 group',null,null,'A',{needs:'group'}],['6 15分',null,null,null,{lastAt:now-900000}],
 ['6 14日超',null,null,null,{lastAt:now-14*day-1}],['6 起点前',null,null,null,{postedAt:now-20*day-1}],
 ['6 unknown',null,null,null,{needs:'unknown'}],
])test(name,async()=>{
 const {judgeSlackOpen}=await import('../src/judge/slack-open.js');
 const result=judgeSlackOpen({item:{...item,...fields},now,limits:CHECK,triage:triage(mark),routed:new Set(),brokenAsks:new Set(),cosByNumber:new Map(cos?[[cos.number,cos]]:[]),...extra});
 assert.deepEqual(result,{quiet:expected==='quiet',message:messages[expected]?messages[expected]+url:null});
});
function input(mark,cos){
 return {now,ledger:{value:{rows:[{id:'a'}]},errors:[]},herdr:{ok:true},cosRecords:cos?[cos]:[],
 slack:{source:{kind:'list',records:[{...item,postedAt:at(960000),related:['a']}]},seen:new Map()},
 extras:{watch:{ok:true,pid:null},events:{ok:true,batches:[]},slackWatch:{ok:true},lastCheck:{ok:true,at:null},archive:{ok:true,ids:[]},slackTriage:triage(mark)}};
}
const kinds=s=>runChecks(s).filter(r=>r.kind.startsWith('slack-')).map(r=>r.kind),old=['slack-unreported','slack-unrouted'];
test('起点・記録・archiveが揃わなければ従来通り、破損はcheck-error',()=>{
 for(const value of [undefined,{...triage(ask),since:null},{ok:false,reason:'破損'}]){
  const s=input(ask,record);s.extras.slackTriage=value;assert.deepEqual(kinds(s),old);
  if(value?.ok===false)assert.equal(runChecks(s)[0].kind,'check-error');
 }
 const s=input(ask,record);s.extras.archive={ok:false,reason:'破損'};assert.deepEqual(kinds(s),old);
});
test('静かな件は3検査に出ず、A〜Eは既存の2検査の後ろ',()=>{
 for(const s of [input({kind:'no-reply'}),input({kind:'replied'}),input(ask,record),input(ask,answer('返さない',1)),input(ask,answer('自分で返す',day))])assert.deepEqual(kinds(s),[]);
 for(const s of [input(),input(ask),input(ask,withdrawn),input(ask,self),input(ask,delegate)])assert.deepEqual(kinds(s),[...old,'slack-open']);
});
test('feed外の札は記録のURLで追い、時刻欠落は期限超過、feedが読めない回は止める',()=>{
 const s=input(ask,self);s.slack.source.records=[];
 assert.deepEqual(runChecks(s),[{kind:'slack-open',id,message:messages.D+url}]);
 s.cosRecords=[answer('自分で返す')];assert.match(runChecks(s)[0].message,/自分で返す/);
 s.slack.source={kind:'missing'};assert.deepEqual(kinds(s),[]);
});
test('見た・24時間超・下書き・中止では残り、現役とarchiveの根拠で消える。読めないarchiveはまとめる',()=>{
 const s=input(),r=s.slack.source.records[0];s.slack.seen.set(id,at(1));assert.deepEqual(kinds(s),['slack-open']);
 s.slack.seen.clear();r.postedAt=at(14*day);assert.deepEqual(kinds(s),['slack-open']);
 r.postedUntil=at(900000);assert.deepEqual(kinds(s),old);r.postedUntil=null;
 const task={id:'a',briefText:url,reports:[],asks:[],records:[],requests:[],stateTrusted:true,reportsReadable:true};
 for(const flag of ['draft','cancel']){s.tasks=[{...task,[flag]:true}];assert.deepEqual(kinds(s),['slack-open']);}
 s.tasks=[task];assert.deepEqual(kinds(s),[]);s.tasks=[];
 s.extras.archive.slackUnreadable=['bad','bad2'];assert.match(runChecks(s).find(r=>r.kind==='unreadable'&&r.id==='archive').message,/bad.*ほか 1 件/);assert.deepEqual(kinds(s),['slack-open']);
 s.extras.archive.slackIds=[id];assert.deepEqual(kinds(s),[]);
});
test('担当に回しても待ち・返さない・24時間以内は静か。壊れた札・期限超過・札なしは従来どおり',()=>{
 for(const cos of [record,answer('返さない',1),answer('自分で返す',day),self,undefined,{...record,error:'破損'}]){
  const s=input(ask,cos);s.extras.archive.slackIds=[id];
  assert.deepEqual(kinds(s),!cos||cos.error||cos===self?old:[]);
 }
});
test('同じ札に複数の投稿があっても連番は一度だけ読む',()=>{
 let reads=0;
 const s=input(ask,{...record,get number(){reads++;return 1;}});
 s.extras.slackTriage.marks.set(id.replace('01','02'),ask);
 assert.deepEqual(kinds(s),[]);assert.equal(reads,1);
});

async function history(t){
 const {root}=await setup(t),dir=join(root,'slack','feed'),file=n=>join(dir,at((3-n)*day).slice(0,10)+'.jsonl');
 await mkdir(dir,{recursive:true});
 const line=row=>JSON.stringify({v:1,at:at(0),id,...row})+'\n';
 await writeFile(join(dir,'../triage.jsonl'),line(ask)+JSON.stringify({v:1,kind:'since',at:at(0)}));
 const base=line({to:'me',channel:'a',external:false,postedAt:at(3*day),url:url+'?x',needs:'other'});
 await writeFile(file(0),base);
 for(let i=1;i<=14;i++)await writeFile(file(i),'');
 async function check(cos=self){
  const s=input(ask,cos);s.now=now+12*day;s.cosRecords=[{...cos,answer:{...cos.answer,at:new Date(s.now-(cos===self?day+1:900001)).toISOString()}}];
  s.slack.source=await readSlackFeed(root);
  s.extras=await readCheckExtras({cosRoot:root,stateDir:join(root,'state')});
  return runChecks(s).filter(r=>r.kind==='slack-open');
 }
 return {file,line,base,check,root};
}
test('14ファイル外の投稿に対する差分だけの返信・反応も追い、欠落・読めない場合は隠さない',async t=>{
 const {file,line,check}=await history(t);
 for(const patch of [{replied:true},{reacted:true}]){
  await writeFile(file(14),line(patch));assert.deepEqual(await check(),[]);
 }
 await unlink(file(0));
 const fallback=[{kind:'slack-open',id,message:messages.D+url}];
 assert.deepEqual(await check(),fallback);
 await symlink(file(14),file(0));assert.deepEqual(await check(),fallback);
});
test('古い投稿の最後の投稿時刻とURLを復元し、needsに関係なく追う',async t=>{
 const {file,line,check}=await history(t);
 await writeFile(file(2),line({postedUntil:at(day)}));
 assert.deepEqual(await check(delegate),[{kind:'slack-open',id,message:messages.E+url+'?x'}]);
});
test('履歴は新しい90ファイルまで。古い返信済みの記録も範囲外なら復元しない',async t=>{
 const {file,line,base,check}=await history(t);
 await writeFile(file(0),base+line({replied:true}));
 for(let i=15;i<90;i++)await writeFile(file(i),'');
 assert.deepEqual(await check(),[]);
 await writeFile(file(90),'');assert.deepEqual(await check(),[{kind:'slack-open',id,message:messages.D+url}]);
});
test('履歴の対象は直近に本体がない札だけ。日本時間の投稿日より前は読まない',async t=>{
 const {file,line,base,root}=await history(t);
 const next='C01:1798210800.000000',link=url.replace('1798199591421519','1798210800000000');
 await writeFile(join(root,'slack/triage.jsonl'),JSON.stringify({v:1,kind:'since',at:at(0)})+'\n'+line(ask)+line({...ask,id:next,url:link}));
 await writeFile(file(0),base.replace(id,next).replace(url,link));
 await writeFile(file(14),base);
 const extras=await readCheckExtras({cosRoot:root,stateDir:join(root,'state')});
 assert.deepEqual([...extras.slackHistory.records.keys()],[]);
});

import {record as demoRecord} from './slack-fixture.js';
test('回した先は検査と同じ集合、見出しを含め最小の依頼に一度だけ',async()=>{
 const {routedSlackIds,slackRoutes}=await import('../src/judge/slack-open.js');
 const {id,url}=demoRecord(),task={id:'DEMO-101',briefText:url+'\n## 依頼 4\n'+url+'\n## 依頼 2（2026-12-01 01:00） '+url,stateText:url.replace('C0','C1'),reportText:url};
 for(const extra of [{},{draft:true},{cancel:true},{id:'cos'},{id:'slack-mention-watch'},{briefText:''},{briefText:url}]){
  const input={...task,...extra};
  assert.deepEqual(slackRoutes(input).map(r=>r.slackId),[...new Set(routedSlackIds(input))]);
 }
 assert.deepEqual(slackRoutes(task),[{slackId:id,request:2,at:new Date(2026,11,1,1).toISOString()},{slackId:id.replace('C0','C1'),request:null,at:null}]);
 assert.equal(slackRoutes({...task,briefText:url})[0].request,null);
});
test('archive の依頼と読み取れないタスクを分ける',async t=>{
 const {root}=await setup(t),dir=join(root,'archive/tasks/DEMO-101'),{id,url}=demoRecord();
 await mkdir(dir,{recursive:true});await mkdir(join(root,'slack'),{recursive:true});
 await writeFile(join(root,'slack/triage.jsonl'),JSON.stringify({v:1,kind:'since',at:new Date(Date.now()-60000).toISOString()}));
 await writeFile(join(dir,'brief.md'),'## 依頼 3\n'+url);
 await symlink('brief.md',join(dir,'report.log'));
 const {archive}=await readCheckExtras({cosRoot:root,stateDir:join(root,'state')});
 assert.deepEqual(archive.slackRoutes,[{id,task:'DEMO-101',request:3,at:null}]);
 assert.deepEqual(archive.slackUnreadable,['DEMO-101']);
});

for(const heading of ['# 参考','## 参考'])test(heading+' で依頼の節を閉じ、後続の URL に番号と日時を付けない',async()=>{
 const {slackRoutes}=await import('../src/judge/slack-open.js');
 const {id,url}=demoRecord();
 const briefText=['## 依頼 3（2026-12-01 01:00）','本文',heading,url].join('\n');
 assert.deepEqual(slackRoutes({id:'DEMO-101',briefText}),[{slackId:id,request:null,at:null}]);
});

for(const fence of ['```','~~~'])test('小見出しと '+fence+' 内の見出しでは依頼の節を切り替えない',async()=>{
 const {slackRoutes}=await import('../src/judge/slack-open.js');
 const {id,url}=demoRecord();
 const briefText=['## 依頼 3','### 詳細',fence+'md','# 例','## 依頼 1',fence,url].join('\n');
 assert.deepEqual(slackRoutes({id:'DEMO-101',briefText}),[{slackId:id,request:3,at:null}]);
});
