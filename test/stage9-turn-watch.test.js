import test from 'node:test';
import assert from 'node:assert/strict';
import {createTurnWatch} from '../src/server/turn-watch.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {validateBoard} from '../src/contract.js';
import {cosFixture,fakeHerdr} from './stage7-helpers.js';

const ask=(extra={})=>({key:'ask:cos:1.md',taskId:'cos',kind:'ask',openId:'open-1',direct:false,title:'CoS の確認',summary:'要約',...extra});
function fixture(t,{notify}={}) {
 let time=0,timer;
 const calls=[],logs=[],data={ledger:{ok:true},herdr:{ok:true},turns:[ask()],cos:{paneId:'wC:p1',status:'idle'},cosAsks:{needsCheck:null},drafts:[],columns:[]};
 const watch=createTurnWatch({getBoard:async()=>data,notify:async message=>{calls.push({at:time,...message});return notify?notify(message):{ok:true};},clock:{now:()=>time,setTimeout(fn){timer=fn;return 1;},clearTimeout(){timer=null;}},log:line=>logs.push(line)});
 t.mock.method(console,'error',()=>{});t.after(()=>watch.stop());
 return {watch,data,calls,logs,async at(ms){time=ms;assert.ok(timer);const fn=timer;timer=null;await fn();}};
}
test('J1: 一回の欠落では再通知せず、30秒連続で消えた後だけ忘れる',async t=>{
 const f=fixture(t);await f.watch.start();f.data.turns=[];await f.at(1000);f.data.turns=[ask()];await f.at(2000);assert.equal(f.calls.length,1);
 f.data.turns=[];await f.at(3000);await f.at(32999);f.data.turns=[ask()];await f.at(33000);assert.equal(f.calls.length,1);
 f.data.turns=[];await f.at(34000);await f.at(64000);f.data.turns=[ask()];await f.at(65000);assert.equal(f.calls.length,2);
});
test('J1: 台帳失敗では新しい通知も鍵の削除もせず、読めない時間を欠落と数えない',async t=>{
 const f=fixture(t);await f.watch.start();f.data.turns=[];await f.at(1000);
 f.data.ledger.ok=false;f.data.turns=[ask({openId:'open-2'})];await f.at(40000);assert.equal(f.calls.length,1);
 f.data.ledger.ok=true;f.data.turns=[];await f.at(41000);f.data.turns=[ask()];await f.at(42000);assert.equal(f.calls.length,1);
});
test('J1: permission の欠落も30秒待ち、herdr失敗中は忘れない',async t=>{
 const f=fixture(t),p=ask({key:'pane:wC:p1',kind:'permission',paneId:'wC:p1',since:'one'});f.data.turns=[p];await f.watch.start();
 f.data.turns=[];await f.at(1000);f.data.herdr.ok=false;await f.at(40000);f.data.herdr.ok=true;f.data.turns=[p];await f.at(41000);assert.equal(f.calls.length,1);
});
test('J2: 同じ行の新しいopenIdと旧方式のsinceは別の問いとして通知する',async t=>{
 const f=fixture(t);await f.watch.start();f.data.turns=[ask({openId:'open-2'})];await f.at(1000);assert.equal(f.calls.length,2);
 f.data.turns=[ask({taskId:'DEMO-1',openId:null,since:'2026-12-01T00:00:00Z',sinceSource:'file'})];await f.at(2000);f.data.turns[0].since='2026-12-01T00:01:00Z';await f.at(3000);assert.equal(f.calls.length,4);
});
test('J2: 手作業の本文か記録時刻が変われば再通知し、観測時刻だけなら通知しない',async t=>{
 const f=fixture(t);f.data.turns=[ask({key:'task:DEMO-1',taskId:'DEMO-1',kind:'manual',openId:null,since:'one',sinceSource:'observed'})];await f.watch.start();
 f.data.turns[0].since='two';await f.at(1000);assert.equal(f.calls.length,1);
 f.data.turns[0].summary='次の用件';await f.at(2000);assert.equal(f.calls.length,2);
 f.data.turns[0].sinceSource='report';await f.at(3000);f.data.turns[0].since='three';await f.at(4000);assert.equal(f.calls.length,4);
 assert.ok(f.logs.every(line=>!line.includes('次の用件')&&!line.includes('要約')));
});
test('J3: 同じ鍵の組は5回で打ち切り、新しい鍵だけ再試行する',async t=>{
 const f=fixture(t,{notify:()=>({ok:false,reason:'rate_limited'})});f.data.turns=[ask(),ask({key:'ask:DEMO-1:2.md',taskId:'DEMO-1'})];await f.watch.start();
 for(const ms of [1000,3000,7000,15000]){f.data.turns.reverse();await f.at(ms);}
 assert.equal(f.calls.length,5);assert.equal(f.logs.filter(line=>line.endsWith('giveup')).length,1);
 await f.at(60000);assert.equal(f.calls.length,5);
 f.data.turns.push(ask({key:'ask:DEMO-2:1.md',taskId:'DEMO-2',title:'新しい確認'}));await f.at(61000);assert.equal(f.calls.length,6);assert.equal(f.calls[5].title,'あなたの番: 新しい確認');
 f.data.turns=[];await f.at(62000);await f.at(92000);f.data.turns=[ask()];await f.at(93000);assert.equal(f.calls.length,7);
});
test('J3: 鍵の組が変わったら連続失敗の回数を数え直す',async t=>{
 const f=fixture(t,{notify:()=>({ok:false,reason:'失敗'})});await f.watch.start();await f.at(1000);await f.at(3000);await f.at(7000);
 f.data.turns.push(ask({key:'ask:DEMO-2:2.md'}));await f.at(15000);assert.equal(f.logs.filter(line=>line.endsWith('giveup')).length,0);
 for(const ms of [31000,63000,123000,183000])await f.at(ms);assert.equal(f.logs.filter(line=>line.endsWith('giveup')).length,1);
});
test('J6: 主担当とCoSがworkingの間だけ未配達の通知を抑える',async t=>{
 const f=fixture(t);f.data.turns=[];f.data.cos.status='working';f.data.cosAsks.needsCheck='答えが届いていない可能性（cos-1）';
 const task={kind:'task',id:'DEMO-1',title:'仕事',leadWorking:true,needsCheck:'答えが届いていない可能性（ask/1）'};f.data.columns=[{cards:[task]}];await f.watch.start();assert.equal(f.calls.length,0);
 task.leadWorking=false;await f.at(1000);assert.equal(f.calls.length,1);assert.equal(f.calls[0].title,'要確認: 仕事');
 f.data.cos.status='idle';await f.at(2000);assert.equal(f.calls.length,2);assert.equal(f.calls[1].title,'要確認: CoS の確認');
});
test('J6: board.cos に実際のpaneの状態を返し契約も検証する',async t=>{
 const f=await cosFixture(t),sources=await readSources({cosRoot:f.root,herdr:fakeHerdr});const b=buildBoard(sources,new Date('2026-11-30T00:00:00Z'));
 assert.equal(b.cos.status,'idle');assert.deepEqual(validateBoard(b),[]);const bad=structuredClone(b);bad.cos.status='invalid';assert.ok(validateBoard(bad).length);
});
test('見張りの3種類をaliveの鍵で一度通知し、台帳失敗中もタスクの鍵を保留する',async t=>{
 const f=fixture(t);f.data.turns=[];f.data.ledger.ok=false;
 f.data.checks=[{kind:'watch-dead',id:'-',message:'見張りが停止'}];await f.watch.start();assert.equal(f.calls.length,1);assert.equal(f.calls[0].title,'要確認: 見張り');assert.ok(f.logs[0].includes('alive:watch-dead'));
 f.data.checks[0].message='見張りが停止 6分';f.data.turns=[ask()];await f.at(1000);assert.equal(f.calls.length,1);
 f.data.checks.push({kind:'slack-watch-stale',id:'-',message:'Slack が古い'});await f.at(2000);assert.equal(f.calls.length,2);
 f.data.ledger.ok=true;await f.at(3000);assert.equal(f.calls.length,3);assert.equal(f.calls[2].title,'あなたの番: CoS の確認');
 f.data.checks.push({kind:'check-gap',id:'-',message:'検査が空いた'});await f.at(4000);assert.equal(f.calls.length,4);
 f.data.ledger.ok=false;f.data.turns=[];await f.at(5000);await f.at(50000);f.data.ledger.ok=true;f.data.turns=[ask()];await f.at(51000);assert.equal(f.calls.length,4);
});
test('台帳失敗中もaliveの欠落を30秒で忘れ、次の停止を通知する',async t=>{
 const f=fixture(t);f.data.turns=[];f.data.ledger.ok=false;f.data.checks=[{kind:'watch-dead',id:'-',message:'停止'}];await f.watch.start();assert.equal(f.calls.length,1);
 f.data.checks=[];await f.at(1000);await f.at(31000);f.data.checks=[{kind:'watch-dead',id:'-',message:'再停止'}];await f.at(32000);assert.equal(f.calls.length,2);
});
test('ボード取得そのものが失敗した時間はaliveの連続欠落に数えない',async t=>{
 let time=0,timer,fail=false,calls=0;const data={ledger:{ok:false},herdr:{ok:true},turns:[],checks:[{kind:'watch-dead',id:'-',message:'停止'}]};
 const watch=createTurnWatch({getBoard:async()=>{if(fail)throw Error('取得失敗');return data;},notify:async()=>{calls++;return {ok:true};},clock:{now:()=>time,setTimeout(fn){timer=fn;return 1;},clearTimeout(){}},log:()=>{}});t.after(()=>watch.stop());t.mock.method(console,'error',()=>{});
 const at=async ms=>{time=ms;await timer();};await watch.start();data.checks=[];await at(1000);fail=true;await at(2000);fail=false;await at(42000);data.checks=[{kind:'watch-dead',id:'-',message:'停止'}];await at(43000);assert.equal(calls,1);
});
for(const partial of ['agentsPartial','workspacesPartial'])test(`Herdrの${partial}中は見えなくなった許可通知の印を保つ`,async t=>{
 const f=fixture(t),p=ask({key:'pane:wC:p1',kind:'permission',paneId:'wC:p1',permissionSeq:5,since:'one'});f.data.turns=[p];await f.watch.start();f.data.turns=[];f.data.herdr[partial]=true;await f.at(1000);await f.at(32000);f.data.herdr[partial]=false;f.data.turns=[p];await f.at(33000);assert.equal(f.calls.length,1);
});
