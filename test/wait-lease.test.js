import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {judgeWaitLease} from '../src/judge/wait-lease.js';

const at='2026-12-01T00:00:00Z';
const input={at,now:Date.parse(at),maxMs:86400000,graceMs:900000};
const judge=(text,extra={})=>judgeWaitLease({...input,text,...extra});

test('次に見るの入口がなければ印なし',()=>{
 assert.deepEqual(judge('予約あり。次に見るのは明日'),{state:'none'});
});

test('全角コロンとTを読み、猶予15分ちょうどまで有効で1ms後に失効',()=>{
 const text='予約。次に見る：　2026-12-01T01:05予定';
 const until=Date.parse('2026-12-01T01:05:00Z'),label='12-01 01:05';
 assert.deepEqual(judge(text),{state:'active',until,label});
 assert.deepEqual(judge(text,{now:until+900000}),{state:'active',until,label});
 assert.deepEqual(judge(text,{now:until+900001}),{state:'lapsed',until,label});
});

for(const suffix of [':99','：00','Z','am','+09:00','-05:00','.5']){
 test(`時刻の直後に「${suffix}」が続く印は書式違反`,()=>{
  assert.deepEqual(judge(`次に見る: 2026-12-01 14:00${suffix}`),{state:'invalid',reason:'形が違います'});
 });
}

test('時刻の直後が文末・空白・句読点・括弧・日本語なら有効',()=>{
 for(const suffix of ['',' 確認','。','、','（予定）',')','予定']){
  const text=`次に見る: 2026-12-01 01:05${suffix}`;
  assert.equal(judge(text).state,'active',text);
 }
});

test('複数・書式・日時・報告との前後・paneの順に理由を返す',()=>{
 for(const [text,reason] of [
  ['次に見る: 未定 次に見る：2026-12-01 01:00','複数あります'],
  ['次に見る: 01:00','形が違います'],
  ['次に見る: 12-01 01:00','形が違います'],
  ['次に見る: 2026-12-01 01:001','形が違います'],
  ['次に見る: 2026-11-31 01:00','日時として読めません'],
  ['次に見る: 2026-12-01 00:00','報告の時刻以前です'],
  ['次に見る: 2026-11-30 23:59','報告の時刻以前です'],
  ['次に見る: 2026-12-01 01:00','報告した pane が今の主担当の pane と違います'],
 ])assert.deepEqual(judge(text,{samePane:false}),{state:'invalid',reason},text);
});

test('数値の報告時刻から24時間ちょうどは有効で1分超過は無効',()=>{
 const extra={at:Date.parse(at)};
 assert.equal(judge('次に見る: 2026-12-02 00:00',extra).state,'active');
 assert.deepEqual(judge('次に見る: 2026-12-02 00:01',extra),{state:'invalid',reason:'報告から 24 時間より先です'});
});

test('東京の現地時刻で日付と年をまたぎ、同日の過去は拒む',()=>{
 const child=spawnSync(process.execPath,['--input-type=module','-e',`
  import {judgeWaitLease} from './src/judge/wait-lease.js';
  const judge=(at,text)=>judgeWaitLease({at,text,now:Date.parse(at),maxMs:86400000,graceMs:900000});
  console.log(JSON.stringify([
   judge('2026-12-01T14:55:00Z','次に見る: 2026-12-02 00:05'),
   judge('2026-12-31T14:55:00Z','次に見る: 2027-01-01 00:05'),
   judge('2026-12-01T14:55:00Z','次に見る: 2026-12-01 23:54')
  ]));
 `],{encoding:'utf8',env:{...process.env,TZ:'Asia/Tokyo'}});
 assert.equal(child.status,0,child.stderr);
 assert.deepEqual(JSON.parse(child.stdout),[
  {state:'active',until:Date.parse('2026-12-01T15:05:00Z'),label:'12-02 00:05'},
  {state:'active',until:Date.parse('2026-12-31T15:05:00Z'),label:'01-01 00:05'},
  {state:'invalid',reason:'報告の時刻以前です'},
 ]);
});
