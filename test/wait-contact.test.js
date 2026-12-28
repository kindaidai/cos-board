import test from 'node:test';
import assert from 'node:assert/strict';
import {waitContact,askEvidence,judgeWaitContact} from '../src/judge/wait-contact.js';

const now=Date.parse('2026-12-02T01:00:00Z'),limit=86400000,old='2026-12-01T00:00:00Z';
const link=hours=>'https://example.slack.com/archives/C123/p'+(now-hours*3600000)+'000';
const judge=(suffix='',records)=>judgeWaitContact({text:'山田さんの返事待ち '+suffix,records,now,limit});
const missing={kind:'wait-unasked'},late={kind:'wait-overdue',hours:25};

test('語中や URL の ask を無視し、中黒で並べた参照は両方読む',()=>{
 assert.deepEqual(waitContact('task/1 2ask/2 _ask/3 -ask/4 .ask/5 https://example.org/ask/6.md ask/7.md・ask/8.md ask/9').asks,[7,8,9]);
});

test('メール・通知・案内の送り先だけなら人待ちにしない',()=>{
 for(const text of ['Aさんにメール済み。CI待ち','Aさんには通知済み','Aさんにも案内済み'])
  assert.equal(waitContact(text).person,false,text);
});

test('異体字・空白、送り先だけの文と待つ言葉を区別する',()=>{
 for(const text of ['宮﨑さんの確認待ち','A　さん','山田さんへ返信済み。返事待ち','山田さんに共有。宮﨑さん待ち'])assert.equal(waitContact(text).person,true,text);
 for(const text of ['たくさん','皆さん','みなさん','お客さん','お子さん','リリース待ち。出たら山田さんへ返信','山田さん宛','山田さんにも連絡'])assert.equal(waitContact(text).person,false,text);
 for(const text of ['人待ちなし','人への待ちは無し'])assert.equal(judge(text),null);
 assert.equal(judgeWaitContact({text:'リリース待ち',now,limit}),null);
});

test('Slack の発言時刻と重複のない ask 番号を読む',()=>{
 assert.deepEqual(waitContact('山田さん '+link(25)+' ask/2.md ask/2 ask/3'),{person:true,optOut:false,slack:['2026-12-01T00:00:00.000Z'],asks:[2,3]});
});

test('PR や未来の時刻は証拠にせず、最新の permalink から24時間超で知らせる',()=>{
 for(const suffix of ['','https://github.com/demo/demo/pull/1',link(-1),link(1)+'0'])assert.deepEqual(judge(suffix),missing);
 assert.deepEqual(judge(link(25)),late);
 assert.equal(judge(link(24)),null);
 assert.equal(judge(link(25)+' '+link(1)),null);
});

const answer={at:old,withdrawn:false,choice:1,choiceText:'まだ待つ（明日まで）'};
for(const label of ['まだ待つ','自分で伝える'])test(label+' は選択肢の区切りまで一致させる',()=>{
 const evidence=choiceText=>askEvidence({answer:{...answer,choiceText,note:'補足'}});
 for(const suffix of ['','（推奨）: …','(推奨)',': …','：…',' …'])assert.equal(evidence(label+suffix),old);
 assert.equal(evidence(label==='まだ待つ'?'まだ待つのをやめる':'自分で伝える必要はない'),null);
});

for(const problem of [{error:'不正'},{ambiguous:true}])test('読めない参照は保留し、別の証拠は使う '+Object.keys(problem)[0],()=>{
 const records=[{number:1,...problem,answer:{...answer,at:new Date(now).toISOString()}},{number:2,answer}];
 assert.equal(judge('ask/1',records),null);
 assert.deepEqual(judge('ask/1 '+link(25),records),late);
 assert.deepEqual(judge('ask/1・ask/2',records),late);
 assert.deepEqual(judge('ask/3',records),missing);
});
test('本人が選んだ「まだ待つ」と補足つきの「自分で伝える」だけを使う',()=>{
 assert.equal(askEvidence({answer}),old);
 assert.equal(askEvidence({answer:{...answer,choiceText:'自分で伝える',note:'口頭'}}),old);
 for(const change of [{choiceText:'自分で伝える',note:'  '},{choiceText:'自分で伝える'},{choiceText:'送る'},{choiceText:'済んだ'},{choiceText:'できない'},{auto:{}},{withdrawn:true},{choice:null,note:'まだ待つ'}])
  assert.equal(askEvidence({answer:{...answer,...change}}),null);
 for(const record of [undefined,{answer:null},{answer,error:'不正'}])assert.equal(askEvidence(record),null);
});

test('参照した ask の時刻と permalink の新しい方から数える',()=>{
 const records=[{number:1,answer},{number:2,answer:{...answer,at:new Date(now).toISOString()}},{number:3,answer:{...answer,at:'不正'}}];
 assert.deepEqual(judge('ask/1.md',records),late);
 assert.deepEqual(judge('ask/3.md ask/4.md',records),missing);
 assert.equal(judge('ask/2.md '+link(25),records),null);
 assert.equal(judge('ask/1.md '+link(1),records),null);
});
