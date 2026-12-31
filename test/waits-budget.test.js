import test from 'node:test';
import assert from 'node:assert/strict';

import {select} from '../src/waits/budget.js';
const now=Date.parse('2026-01-01T10:00'),hour=3600000;
const rows=Array.from({length:200},(_,i)=>({kind:'wait-stale',id:String(i),time:now+i,origin:'import'}));
const idle={kind:'pr-idle',id:'acme/app#1',time:now};
test('200 件の移し替えは同時に 5 件、翌日も別枠',()=>{
 const a=select(rows,{now});
 assert.equal(a.rows.length,6);
 assert.match(a.rows.at(-1).message,/195 件（移し替え 195・新しい分 0）。いちばん古い時機は 01-01 10:00/);
 const b=select([...rows,idle],{now:now+24*hour,shown:a.shown});
 assert.equal(b.rows.filter(r=>r.origin==='import').length,5);
 assert.ok(b.rows.includes(idle));
});
test('新しい分は影響・種類・時機順、48 時間で枠外',()=>{
 const fresh=rows.slice(0,15).map(r=>({...r,origin:'cli'}));
 fresh.push({...idle,impact:'high'});
 const a=select(fresh,{now});
 assert.deepEqual(a.rows.slice(0,5).map(r=>r.id),[idle.id,'0','1','2','3']);
 assert.equal(select(fresh.slice(5),{now,shown:a.shown}).rows.map(r=>r.kind).join(),'pr-idle,waits-queue');
 assert.equal(select(fresh,{now:now+48*hour,shown:a.shown}).rows.length,16);
});
test('夜は隠し 9 時に戻す。壊れた台帳からは新規を出さない',()=>{
 const a=select([idle],{now});
 const all=[idle,{kind:'wait-met',id:'a',datetime:true},{kind:'check-error',id:'b'}];
 const b=select(all,{now,shown:a.shown,local:()=>new Date('2026-01-01T22:00')});
 assert.deepEqual(b.rows.map(r=>r.id).sort(),['a','b']);
 assert.equal(select(all,{now:now+23*hour,shown:b.shown}).rows.length,3);
 assert.deepEqual(select(all,{now,shown:a.shown,errors:[3]}).rows.map(r=>r.id).sort(),[idle.id,'waits-log']);
});
