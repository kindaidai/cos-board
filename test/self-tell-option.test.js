import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {setup} from './answer-helpers.js';
import * as contact from '../src/judge/wait-contact.js';
import * as contract from '../src/answer/ask-contract.js';

const blocked=[
 '金田一さんが口頭などで、2 人に mcpgw-staging への接続だけ頼む（推奨）: 接続したら監査ログから ID を取り、2 人を足す',
 '送らない: 金田一さんが 2 人に伝える',
 '送らない（自分で伝える）',
 '自分で頼む: Slack などで直接頼む。Claude は何もしない',
 'あなたが自分で馬橋さんに頼む',
 '送らず、あなたが小林さんに話す: 答えを ask で戻してもらう',
 '送らない: 口頭などで伝える',
 '自分で送る: DM からコピーして自分で送る。Claude は送らない',
 '送らない（あなたが自分で返す）: こちらからは送らず、送ったかをあとでスレッドで確かめる',
 '送らない: 知らせはあなたが自分で送ります',
 '本人から連絡する','ユーザーが聞く','ご自身から頼んでください',
];
const allowed=[
 '自分で伝える: いつ・どう伝えたかを補足に書いてください',
 '自分で伝える（補足に書く）',
 'まだ待つ','送らない: 今回は見送る',
 '2 人に送る（推奨）: 本人名義で、DM に 1 通ずつ送る',
 'A で送る（あなたが呉さんにあらためて頼んでいる、と書く）（推奨）',
 'Google Tasks には入れず、ユーザーが声をかけたときにやる',
 '自分で確かめる: 担当を立てない',
 'あなたが手でマージする: マージの連絡を受けたら後片付けをする',
 '徳泉さん・奥苑さんの連絡先を自分で伝える: 最後の 1 文を外して送る',
 '山本さんにだけ送る: 呉さんには金田一さんから伝える',
 'あなたが staging で 1 回引いて「今日已遊玩」を確かめてから送る: 引いたら「済んだ」と答えてください',
];
for(const [expected,examples] of [[true,blocked],[false,allowed]]){
 test(`selfTellOption が ${expected} になる選択肢`,()=>{
  for(const text of examples)assert.equal(contact.selfTellOption(text),expected,text);
 });
}

const ask='# 連絡方法\n## 問い\nどうしますか\n## 選択肢\n1. まだ待つ\n2. **自分で頼む**\n3. 自分で送る\n';
const work='# 連絡\n- 件: 作業の確認\n- 種類: 作業\n## 作業\n自分で頼む\n';
const reason='選択肢 2 は、本人が相手に伝える・頼む形です。名前を「自分で伝える: いつ・どう伝えたかを補足に書いてください」にしてください。Claude が送る案は [Slack] の問いにして、## 全文 に文面を書きます';

test('旧形式も読め、公開時の検査は最初の該当番号を知らせる',()=>{
 const parsed=contract.parseAskContract(ask);
 assert.equal(parsed.ok,true);
 assert.equal(contract.selfTellProblem(parsed.value),reason);
 assert.equal(contract.selfTellProblem(contract.parseAskContract(work).value),null);
});

test('open は不正な名前の問いを保存せず、作業は公開する',async t=>{
 const {root,dir}=await setup(t);
 const open=()=>spawnSync(process.execPath,['bin/cos-answer.js','--cos-root',root,'open','DEMO-101','1'],
  {encoding:'utf8',env:{...process.env,CLAUDE_CODE_SESSION_ID:'lead-session'}});
 await writeFile(join(dir,'1.md'),ask);
 const result=open();
 assert.equal(result.status,2,result.stderr);
 assert.ok(result.stderr.includes(reason),result.stderr);
 assert.ok(!(await readdir(dir)).includes('1.open.json'));
 await writeFile(join(dir,'1.md'),work);
 assert.equal(open().status,0);
});

test('scan は番号順に該当する選択肢を全て出し、問い単位で集計する',async t=>{
 const {root,dir}=await setup(t);
 await writeFile(join(dir,'10.md'),ask);
 await writeFile(join(dir,'2.md'),ask);
 await writeFile(join(dir,'3.md'),work);
 await writeFile(join(dir,'4.md'),'読めない');
 const result=spawnSync(process.execPath,['bin/cos-ask-scan.js',join(root,'tasks')],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.deepEqual(result.stdout.trimEnd().split('\n'),[
  'DEMO-101/ask/2.md\t2\t自分で頼む',
  'DEMO-101/ask/2.md\t3\t自分で送る',
  'DEMO-101/ask/10.md\t2\t自分で頼む',
  'DEMO-101/ask/10.md\t3\t自分で送る',
  '総数 5　読めた数 4　止まる問いの数 2',
 ]);
});

test('本人が相手に送る・頼む形は、語順や補足の括弧、長さが違っても止める',()=>{
  for(const text of [
    '本人が山田さんに依頼を送る','自分で山田さんに依頼を送る: Slack の DM','あなたが 2 人に DM を送る（推奨）',
    '自分で（Slack で）2 人に頼む','2 人に自分で接続だけ頼む','自分で'+'あ'.repeat(60)+'頼む',
  ])assert.equal(contact.selfTellOption(text),true,text);
});

test('本人が相手に連絡しない形は止めない',()=>{
  for(const text of [
    '自分で連絡先を確認する','本人が連絡を待つ','本人が連絡待ちにする','自分で伝える必要はない','あなたが伝えなくてよい形にする',
    '送らない: 先方から口頭で回答済み','送らない: 山田さんから返事が届いている',
  ])assert.equal(contact.selfTellOption(text),false,text);
});
