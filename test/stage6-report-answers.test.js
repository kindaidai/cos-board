import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setup,question} from './answer-helpers.js';
import {fakeHerdr} from './helpers.js';
import {legacyAnswers} from '../src/judge/task-asks.js';
import {parseReportLog} from '../src/parse/report-log.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
const run=promisify(execFile);
const report=(body,state='working',seq=1)=>`${seq}\t2026-11-30T00:00:00Z\t2\t${state}\tw1AV:p1\t${body}\n`;
const received='ask/1.md の答えを pane で直接受けた';
const parsed=text=>parseReportLog(text).value;

for(const [body,want] of [
 [received,[1]],['ask/1 の答えを pane で直接受けた',[1]],
 ['ask/1.md・ask/2.md の答えを pane で直接受けた。作業を続ける',[1,2]],
 ['ask/1〜3 の答えを pane で直接受けた',[1,2,3]],
 ['ask/1.md、2,ask/3.md の答えを pane で直接受けた',[1,2,3]],
 ['ask/1からask/3 の答えを pane で直接受けた',[1,2,3]],
 ['ask/1~3 の答えを pane で直接受けた',[1,2,3]],
 ['ask/1-3 の答えを pane で直接受けた',[1,2,3]],
 ['補足: '+received,[]],['\n'+received,[]],
 ['ask/1.md の答えを受領（12345678）',[]],
 ['ask/3〜1 の答えを pane で直接受けた',[]],
 ['ask/1・不明 の答えを pane で直接受けた',[]],
 ['ask/1〜100 の答えを pane で直接受けた',[]],
])test(`報告の先頭の回答記法を読む: ${JSON.stringify(body)}`,()=>{
 assert.deepEqual([...legacyAnswers(null,null,parsed(report(body)))],want);
});
for(const state of ['working','done','note','need-user','need-external'])test(`報告の状態 ${state} を区別する`,()=>{
 assert.deepEqual([...legacyAnswers(null,null,parsed(report(received,state)))],['working','done'].includes(state)?[1]:[]);
});
test('読めない報告行は数えず、読める過去の報告行は使う',()=>{
 const text=report(received)+'壊れた行\n'+report('ask/2 の答えを pane で直接受けた').replace('\t2\tworking','\t不明\tworking')+report('通常の報告','done',4);
 assert.deepEqual([...legacyAnswers(null,null,parsed(text))],[1]);
});

async function fixture(t){
 const f=await setup(t);
 await writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | w1AV |\n');
 await writeFile(join(f.dir,'../state.md'),'- 段階: 主担当起動済み\n- workspace: w1AV\n- 主担当: 名前 DEMO-101 / pane w1AV:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 2 | 作業 | 受領済み |\n');
 await writeFile(join(f.dir,'../brief.md'),'');
 return f;
}
const herdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:{[kind==='agent'?'agents':'workspaces']:[]}})})};
const board=async root=>buildBoard(await readSources({cosRoot:root,herdr}),new Date('2026-11-30T00:01:00Z'),{answerEnabled:true});
const card=b=>b.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101');
test('ボードは過去の報告で旧方式の問いを答え済みにする',async t=>{
 const f=await fixture(t);await writeFile(join(f.dir,'../report.log'),report(received)+report('通常の報告','working',2));
 const b=await board(f.root);assert.equal(card(b).asks[0].state,'legacy-answered');assert.equal(card(b).asks[0].answered,true);assert.equal(b.turns.filter(t=>t.askFile).length,0);
});
test('open済みは報告で混在にせず、回答記録だけで決める',async t=>{
 const f=await fixture(t);assert.equal((await openAsk(f.args)).code,'ok');
 await writeFile(join(f.dir,'2.md'),question);await writeFile(join(f.dir,'../report.log'),report('ask/1〜2 の答えを pane で直接受けた'));
 let c=card(await board(f.root));assert.equal(c.asks[0].state,'waiting');assert.equal(c.asks[0].answered,false);assert.deepEqual(c.diagnostics,[]);assert.notEqual(c.asks[0].answerBlocked?.code,'mixed_protocol');assert.equal(c.asks[1].state,'legacy-answered');
 assert.equal((await openAsk(f.args)).code,'already');
 await putAnswer({...f.args,choice:1});c=card(await board(f.root));assert.equal(c.asks[0].state,'answered');
});
test('cos-answer openは報告で旧経路の答え済みなら記録を作らず断る',async t=>{
 const f=await fixture(t);await writeFile(join(f.dir,'../report.log'),report(received,'done'));
 await assert.rejects(run(process.execPath,['bin/cos-answer.js','--cos-root',f.root,'open','DEMO-101','1'],{env:{...process.env,CLAUDE_CODE_SESSION_ID:'lead-session'}}),e=>e.code===2&&/旧経路で答え済み/.test(e.stderr));
 await assert.rejects(access(join(f.dir,'1.open.json')),{code:'ENOENT'});
});
test('cos-eventsは報告で答え済みになった旧方式のask行を出さず、open済みは出す',async t=>{
 const f=await fixture(t);await writeFile(join(f.dir,'2.md'),question);assert.equal((await openAsk({...f.args,ask:2})).code,'ok');
 await writeFile(join(f.dir,'../report.log'),report('ask/1〜2 の答えを pane で直接受けた','done'));
 const result=await run(process.execPath,['bin/cos-events.js','--cos-root',f.root,'--herdr',fakeHerdr,'--settle-ms','1'],{env:{...process.env,COS_BOARD_STATE_DIR:join(f.root,'events-state')},timeout:10000});
 assert.doesNotMatch(result.stdout,/^ask\tDEMO-101\t1\t/m);assert.match(result.stdout,/^ask\tDEMO-101\t2\t2\t/m);
});
