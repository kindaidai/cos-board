import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile,readdir,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {setup,waitUntil} from './answer-helpers.js';
import {runEvents} from '../src/watch/run.js';
import {eventDirectory,createEventStore} from '../src/watch/store.js';
const snapshot=()=>({ledger:{ok:true},rows:[{id:'DEMO-101',workspace:''}],tasks:{'DEMO-101':{asks:[{number:1,protocol:2,openId:'o',state:'waiting',title:'秘密の問い'}]}},herdr:{workspaces:[],agents:[]}});
async function fixture(t){const {root}=await setup(t);await writeFile(join(root,'ledger.md'),'ledger');return {cosRoot:root,stateDir:join(root,'state'),eventDir:await eventDirectory(join(root,'state'),root),intervalMs:5,settleMs:10};}
test('settle中の引き継ぎでは控えも項目も出さない',async t=>{
 const options=await fixture(t);const result=await runEvents(options,{read:async()=>snapshot(),sleep:async()=>{await writeFile(join(options.cosRoot,'watch.pid'),'222\n');},pid:111});
 assert.equal(result.code,3);assert.doesNotMatch(result.stdout,/^ask\t/m);assert.deepEqual(await readdir(options.eventDir),[]);
});
test('settle中に解決した問いは出さない',async t=>{
 const options=await fixture(t),controller=new AbortController();let resolved=false;
 const result=await runEvents({...options,signal:controller.signal},{read:async()=>{const s=snapshot();if(resolved)s.tasks['DEMO-101'].asks=[];return s;},sleep:async ms=>{if(ms===10)resolved=true;else controller.abort();}});
 assert.equal(result.stdout,'');assert.deepEqual(await readdir(options.eventDir),[]);
});
test('同じkeysの控えが30秒以内なら残り時間を待つ',async t=>{
 const options=await fixture(t);const store=await createEventStore(options.stateDir,{cosRoot:options.cosRoot});await store.saveBatch(['ask:DEMO-101:1:o'],1000);let time=1000;const waits=[];
 const result=await runEvents({...options,batchCooldownMs:30000},{read:async()=>snapshot(),now:()=>time,sleep:async ms=>{waits.push(ms);time+=ms;}});
 assert.equal(result.code,0);assert.ok(waits.includes(29990));assert.ok(time>=31000);
});
test('台帳の一時失敗は一覧の失敗回数に数えず、回復してから続ける',async t=>{
 const options=await fixture(t);let reads=0;
 const result=await runEvents({...options,maxFailures:2},{read:async()=>{const s=snapshot();s.tasks['DEMO-101'].asks=[];reads++;if(reads===2)s.ledger.ok=false;if(reads>=3){s.herdr=null;s.herdrError='一覧失敗';}return s;},sleep:async()=>{}});
 assert.equal(result.code,1);assert.equal(reads,4);assert.match(result.stderr,/一覧失敗/);
});
test('2つの見張りが同時に動いても後から起動した方へ引き継ぐ',async t=>{
 const options=await fixture(t);let release,waiting=false;
 const first=runEvents(options,{pid:111,read:async()=>snapshot(),sleep:()=>{waiting=true;return new Promise(r=>{release=r;});}});
 await waitUntil(()=>waiting);const second=await runEvents(options,{pid:222,read:async()=>snapshot(),sleep:async()=>{}});release();
 assert.equal(second.code,0);assert.equal((await first).code,3);assert.equal((await readdir(options.eventDir)).filter(n=>n.startsWith('batch-')).length,1);
});
test('watch.pidのsymlink越しに別のファイルを書き換えない',async t=>{
 const options=await fixture(t),target=join(options.cosRoot,'untouched');await writeFile(target,'そのまま');await symlink(target,join(options.cosRoot,'watch.pid'));
 const result=await runEvents(options,{read:async()=>snapshot(),sleep:async()=>{}});assert.equal(result.code,2);assert.equal(await readFile(target,'utf8'),'そのまま');
});


test('一覧が取れなくてもaskはmax-failuresを待たずに出す',async t=>{
 const options=await fixture(t);let reads=0;
 const result=await runEvents({...options,maxFailures:100},{read:async()=>{const s=snapshot();if(++reads===1)s.tasks['DEMO-101'].asks=[];else s.herdr=null;return s;},sleep:async()=>{}});
 assert.equal(result.code,0);assert.match(result.stdout,/^ask\t/m);assert.ok(reads<100);
});

for(const [count,expected] of [[1,120000],[2,240000],[3,480000],[5,1800000]])test(`answerの確認${count}回後は${expected}ms待って再通知する`,async t=>{
 const options=await fixture(t),store=await createEventStore(options.stateDir,{cosRoot:options.cosRoot});let time=45000;
 for(let i=0;i<count;i++){const b=await store.saveBatch(['answer:DEMO-101:1:a'],time);await store.markDone(b.id,time);}
 const s=snapshot();s.tasks['DEMO-101'].asks=[];s.tasks['DEMO-101'].records=[{number:1,answer:{answerId:'a',at:new Date(0).toISOString()}}];
 const r=await runEvents({...options,intervalMs:60000},{now:()=>time,read:async()=>s,sleep:async ms=>{time+=ms;}});assert.equal(r.code,0);assert.equal(time-45000,expected+10);
});

test('settle中も一覧の連続失敗を数え、上限なら項目を出して1',async t=>{
 const options=await fixture(t);let reads=0;
 const result=await runEvents({...options,maxFailures:2},{read:async()=>{const s=snapshot();if(++reads===1)s.tasks['DEMO-101'].asks=[];else{s.herdr=null;s.herdrError='一覧失敗';}return s;},sleep:async()=>{}});
 assert.equal(result.code,1);assert.match(result.stdout,/^ask\t/m);assert.match(result.stderr,/一覧失敗/);
});

test('未作成workspaceの古い控えがあってもclosedを再出力せず、新しい問いを出す',async t=>{
 const options=await fixture(t),store=await createEventStore(options.stateDir,{cosRoot:options.cosRoot});
 await store.saveBatch(['closed:DEMO-101:（未作成）'],0);
 const result=await runEvents(options,{read:async()=>{const s=snapshot();s.rows[0].workspace='（未作成）';s.rows[0].ledgerStateRaw='下書き';return s;},sleep:async()=>{}});
 assert.equal(result.code,0);assert.match(result.stdout,/^ask\t/m);assert.doesNotMatch(result.stdout,/^closed\t/m);
});
test('起動時の一覧は指定回数読み直し、一時失敗を正常に回復する',async t=>{
 const options=await fixture(t);let reads=0,waits=[];
 const result=await runEvents({...options,startupRetries:2},{read:async()=>{const s=snapshot();if(++reads===1)s.herdr=null;return s;},sleep:async ms=>waits.push(ms)});assert.equal(result.code,0);assert.equal(reads,3);assert.deepEqual(waits,[5,10]);
});
test('起動時の再試行中もpidの引き継ぎを確かめる',async t=>{
 const options=await fixture(t);let reads=0;
 const result=await runEvents({...options,startupRetries:5},{read:async()=>{reads++;return {...snapshot(),herdr:null};},sleep:async()=>writeFile(join(options.cosRoot,'watch.pid'),'222\n'),pid:111});assert.equal(result.code,3);assert.equal(reads,1);
});
test('起動時の再試行を使い切ったら1、走行中の台帳連続失敗は上限で2',async t=>{
 const options=await fixture(t);let reads=0;
 let result=await runEvents({...options,startupRetries:2},{read:async()=>{reads++;return {...snapshot(),herdr:null,herdrError:'一覧失敗'};},sleep:async()=>{}});assert.equal(reads,3);assert.equal(result.code,1);
 reads=0;result=await runEvents({...options,maxLedgerFailures:3},{read:async()=>{const s=snapshot();s.tasks['DEMO-101'].asks=[];if(++reads>6)throw Error('台帳失敗の回数が制限されていません');if(reads>1)s.ledger={ok:false,reason:'台帳失敗'};return s;},sleep:async()=>{}});assert.equal(result.code,2);assert.equal(reads,4);assert.match(result.stderr,/台帳失敗/);
});
test('ledger-errorの確認印は掃除で消さず、更新時刻が変われば再出力する',async t=>{
 const options=await fixture(t),store=await createEventStore(options.stateDir,{cosRoot:options.cosRoot}),key='ledger-error:-:5:2026-12-01T00:00:00Z';const batch=await store.saveBatch([key],0);await store.markDone(batch.id,0);let reads=0;
 const result=await runEvents(options,{read:async()=>{const s=snapshot();s.tasks['DEMO-101'].asks=[];if(reads>6)throw Error('ledger-errorが出ません');s.ledger={ok:true,errors:[{line:5,message:'表の行を解釈できません'}],mtime:++reads<3?'2026-12-01T00:00:00Z':'2026-12-01T00:01:00Z'};return s;},sleep:async()=>{}});assert.equal(result.code,0);assert.match(result.stdout,/ledger-error\t-\t5\t/);assert.ok((await store.readSeen()).has(key));assert.ok(reads>=3);
});
test('起動時の再試行中に台帳が一時失敗しても、両方回復したら正常な出力に戻る',async t=>{
 const options=await fixture(t);let reads=0;const result=await runEvents(options,{read:async()=>{const s=snapshot();reads++;if(reads===1)s.herdr=null;if(reads===2){s.herdr=null;s.ledger={ok:false,reason:'台帳失敗'};}return s;},sleep:async()=>{}});assert.equal(result.code,0,result.stderr);assert.match(result.stdout,/^ask\t/m);
});
test('台帳の崩れた行に隠れたタスクの確認印を掃除しない',async t=>{
 const options=await fixture(t),store=await createEventStore(options.stateDir,{cosRoot:options.cosRoot}),key='report:DEMO-102:1:2026-12-01T00:00:00.000Z';const batch=await store.saveBatch([key],0);await store.markDone(batch.id,0);
 const result=await runEvents(options,{read:async()=>{const s=snapshot();s.ledger.errors=[{line:6,message:'表の行を解釈できません'}];s.ledger.mtime='2026-12-01T00:00:00Z';return s;},sleep:async()=>{}});assert.equal(result.code,0);assert.ok((await store.readSeen()).has(key));assert.match(result.stdout,/^ask\tDEMO-101/m);
});

import {record} from './slack-fixture.js';
function withSlackReport(s,urgent){
 const watch='slack-mention-watch',{id,url}=record();
 s.rows.push({id:watch});
 s.tasks[watch]={report:{kind:'text',text:'1\t2026-12-01T01:23:08Z\t2\tdone\twD1:p1\t'+url+'\n'}};
 if(urgent)s.slackUrgent=new Set([id]);
 return s;
}
for(const [label,arrival,expected,cost=0,urgent=3000,cool=false] of [
 ['最初から急ぎ',0,3000],['途中で急ぎ',5000,8000],['直前でも延長しない',19000,20000],
 ['feed なし',Infinity,20000],['再読時間を含める',0,3200,200],['通常と同じ待ち',0,20000,0,20000],
 ['cooldown 中に急ぎ',22000,25000,0,3000,true],
])test(label,async t=>{
 const options=await fixture(t);
 if(cool)await (await createEventStore(options.stateDir,options)).saveBatch(['ask:DEMO-101:1:o'],0);
 let time=0,reads=0;
 const result=await runEvents({...options,intervalMs:1000,settleMs:20000,urgentSettleMs:urgent},{
  now:()=>time,sleep:async ms=>{time+=ms;},read:async()=>{
   if(reads++)time+=cost;
   const s=snapshot();
   if(time>=arrival||arrival===Infinity)withSlackReport(s,time>=arrival);
   return s;
  },
 });
 assert.match(result.stdout,/^ask\t[\s\S]+\nreport\t/);
 assert.equal(time,expected);
 if(urgent>=20000)assert.equal(reads,2);
});

test('急ぎを待つ途中で台帳が一時的に読めなくても締め切りを延ばさない',async t=>{
 const options=await fixture(t);
 let time=0;
 const result=await runEvents({...options,intervalMs:1000,settleMs:20000},{
  now:()=>time,sleep:async ms=>{time+=ms;},read:async()=>{
   const s=snapshot();
   s.ledger.ok=time!==1000;
   return withSlackReport(s,true);
  },
 });
 assert.equal(result.code,0);assert.equal(time,3000);
});

test('台帳の再試行は急ぎの締め切りに合わせ、期限後は通常の間隔に戻す',async t=>{
 const options=await fixture(t),reads=[];
 let time=0;
 const result=await runEvents({...options,intervalMs:2500,settleMs:20000,urgentSettleMs:3000},{
  now:()=>time,sleep:async ms=>{time+=ms;},read:async()=>{
   reads.push(time);
   const s=withSlackReport(snapshot(),true);
   s.ledger.ok=reads.length===1||reads.length>=4;
   return s;
  },
 });
 assert.equal(result.code,0);
 assert.deepEqual(reads,[0,2500,3000,5500]);
});

test('急ぎの待機中に Herdr が失敗上限に達した回で未確認項目を出して終了する',async t=>{
 const options=await fixture(t);
 let time=0;
 const result=await runEvents({...options,intervalMs:1000,settleMs:20000,urgentSettleMs:3000,maxFailures:2},{
  now:()=>time,sleep:async ms=>{time+=ms;},read:async()=>{
   const s=withSlackReport(snapshot(),true);
   if(time===1000||time===2000){s.herdr=null;s.herdrError='一覧失敗';}
   return s;
  },
 });
 assert.equal(result.code,1);
 assert.equal(time,2000);
 assert.match(result.stdout,/^ask\t[\s\S]+\nreport\t[\s\S]+\nbatch\t/);
 assert.match(result.stderr,/一覧失敗/);
});
