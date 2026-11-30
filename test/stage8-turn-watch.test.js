import test from 'node:test';
import assert from 'node:assert/strict';
import {createTurnWatch} from '../src/server/turn-watch.js';
const turn=(key,extra={})=>({key,kind:'ask',direct:false,title:key,summary:'要約',label:null,deadline:null,...extra});
const board=()=>({herdr:{ok:true},turns:[],cos:{paneId:'wC:p1'},cosAsks:{needsCheck:null},drafts:[],columns:[]});
function clock(){let time=0,id=0;const tasks=new Map();return {now:()=>time,setTimeout(fn,ms){const key=++id;tasks.set(key,{fn,at:time+ms});return key;},clearTimeout:id=>tasks.delete(id),async step(){assert.equal(tasks.size,1);const [key,task]=[...tasks][0];tasks.delete(key);time=task.at;await task.fn();},get size(){return tasks.size;}};}
function setup(t,options={}){const time=clock(),data=board(),calls=[],logs=[],errors=[];t.mock.method(console,'error',value=>errors.push(value));const watch=createTurnWatch({getBoard:async()=>data,notify:async n=>{calls.push({...n,at:time.now()});return {ok:true};},clock:time,log:x=>logs.push(x),...options});t.after(()=>watch.stop());return {watch,time,data,calls,logs,errors};}

test('最初の複数件を一度だけまとめ、増加・消滅と再出現を反映する',async t=>{
 const f=setup(t);f.data.turns=[turn('a'),turn('b')];await f.watch.start();assert.equal(f.calls[0].title,'あなたの番が 2 件あります');assert.equal(f.calls[0].body,'a、b');await f.time.step();assert.equal(f.calls.length,1);
 f.data.turns.push(turn('c'));await f.time.step();assert.equal(f.calls[1].title,'あなたの番: c');
 f.data.turns.push(turn('d'),turn('e'),turn('f'));await f.time.step();assert.equal(f.calls[2].title,'あなたの番が 3 件増えました');
 f.data.turns=[];await f.time.step();for(let i=0;i<30;i++)await f.time.step();f.data.turns=[turn('a')];await f.time.step();assert.equal(f.calls[3].title,'あなたの番: a');
 assert.match(f.logs[0],/notify 2 a\|[a-f0-9]{64} ok$/);assert.ok(!f.logs.join('').includes('要約'));
});
test('空の最初の回は通知しない。札・種類・日本時間の期限を組み立てる',async t=>{
 const f=setup(t);await f.watch.start();assert.equal(f.calls.length,0);f.data.turns=[turn('ask:cos:1.md',{title:'CoS の確認',label:'cos-1',deadline:'2026-11-30T00:30:00Z'})];await f.time.step();
 assert.deepEqual(f.calls[0],{title:'あなたの番: CoS の確認',body:'【cos-1】 質問に答える 期限 09:30 要約',sound:'request',at:1000});
});
test('direct は CoS 自身の permission だけ。permission のみは消音し since の変更を通知する',async t=>{
 const f=setup(t),permission=turn('pane:wC:p1',{kind:'permission',direct:true,paneId:'wC:p1',since:'one'});
 f.data.turns=[turn('direct',{direct:true}),turn('other',{kind:'permission',direct:true,paneId:'wX:p1'}),permission];await f.watch.start();assert.equal(f.calls.length,1);assert.equal(f.calls[0].sound,'none');
 permission.since='two';await f.time.step();assert.equal(f.calls.length,2);assert.equal(f.calls[1].sound,'none');
 f.data.turns=[{...permission,since:'three'},turn('a')];await f.time.step();assert.equal(f.calls[2].sound,'request');
});
test('permission off と herdr-silent の音を守る',async t=>{
 const f=setup(t,{permission:false,sound:'none'});f.data.turns=[turn('permission',{kind:'permission'}),turn('ask')];await f.watch.start();assert.equal(f.calls.length,1);assert.equal(f.calls[0].title,'あなたの番: ask');assert.equal(f.calls[0].sound,'none');
});
test('CoS とタスクの未配達だけを要確認として通知する',async t=>{
 const f=setup(t);f.data.cosAsks.needsCheck='答えが届いていない可能性（cos-1）';await f.watch.start();assert.equal(f.calls[0].title,'要確認: CoS の確認');assert.equal(f.calls[0].body,f.data.cosAsks.needsCheck);await f.time.step();assert.equal(f.calls.length,1);
 f.data.columns=[{cards:[{kind:'task',id:'DEMO-1',title:'仕事',needsCheck:'答えが届いていない可能性（ask/1）'},{kind:'task',id:'DEMO-2',title:'別',needsCheck:'公開後に変更'}]}];await f.time.step();assert.equal(f.calls[1].title,'要確認: 仕事');
});
test('起動直後の rate_limited も 1秒・2秒・4秒で再試行し、その時点の対象をまとめる',async t=>{
 const attempts=[];let time;const f=setup(t,{notify:async n=>{attempts.push({...n,at:time.now()});return attempts.length<4?{ok:false,reason:'rate_limited'}:{ok:true};}});time=f.time;f.data.turns=[turn('a')];await f.watch.start();await time.step();await time.step();assert.deepEqual(attempts.map(a=>a.at),[0,1000]);f.data.turns.push(turn('b'));await time.step();await time.step();await time.step();await time.step();await time.step();
 assert.deepEqual(attempts.map(a=>a.at),[0,1000,3000,7000]);assert.equal(attempts[3].body,'a、b');assert.equal(f.errors.length,1);await time.step();assert.equal(attempts.length,4);
});
test('再試行間隔は最大60秒で、成功後は次の通知の再試行回数を戻す',async t=>{
 const attempts=[];let time,succeed=false;const f=setup(t,{notify:async n=>{attempts.push({at:time.now(),...n});if([4,8].includes(attempts.length))f.data.turns.push(turn('new-'+attempts.length));return succeed?{ok:true}:{ok:false,reason:'失敗'};}});time=f.time;f.data.turns=[turn('a')];await f.watch.start();for(let i=0;i<190;i++)await time.step();assert.deepEqual(attempts.map(a=>a.at),[0,1000,3000,7000,15000,31000,63000,123000,183000]);
 succeed=true;for(let i=0;i<53;i++)await time.step();assert.equal(attempts.at(-1).at,243000);
 succeed=false;f.data.turns.push(turn('b'));await time.step();await time.step();assert.deepEqual(attempts.slice(-2).map(a=>a.at),[244000,245000]);
});
test('herdr 取得失敗中は permission の印を保持し、ほかの通知は進める',async t=>{
 const f=setup(t);const p=turn('pane:wC:p1',{kind:'permission',paneId:'wC:p1',since:'one'});f.data.turns=[p];await f.watch.start();f.data.herdr.ok=false;f.data.turns=[turn('a')];await f.time.step();assert.equal(f.calls.length,2);f.data.herdr.ok=true;f.data.turns=[p,turn('a')];await f.time.step();assert.equal(f.calls.length,2);
});
test('取得失敗は状態を変えず、エラーを繰り返さず、stop 後は再取得しない',async t=>{
 let fail=false,reads=0;const data=board();data.turns=[turn('a')];const f=setup(t,{getBoard:async()=>{reads++;if(fail)throw Error('取得失敗');return data;}});await f.watch.start();fail=true;await f.time.step();await f.time.step();assert.equal(f.errors.length,1);fail=false;await f.time.step();assert.equal(f.calls.length,1);f.watch.stop();assert.equal(f.time.size,0);assert.equal(reads,4);
});
test('処理を重ねず、取得中に止めたら通知も次の予約もしない',async t=>{
 let release,reads=0;const f=setup(t,{getBoard:()=>{reads++;return new Promise(r=>{release=r;});}});const pending=f.watch.start();f.watch.start();assert.equal(reads,1);assert.equal(f.time.size,0);f.watch.stop();release({...board(),turns:[turn('a')]});await pending;assert.equal(f.calls.length,0);assert.equal(f.time.size,0);
});
