import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {setup,question} from './answer-helpers.js';
import {parseAsk} from '../src/parse/ask.js';
import {parseAskContract} from '../src/answer/ask-contract.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {validateAnswerRecord} from '../src/contract.js';
const work='# ask/1 マージ\n- 件: 作業の確認\n- 種類: 作業\n- 依頼: 2\n## 作業\ngh pr merge 1 を実行してください\n';
const options=[{id:1,text:'済んだ',recommended:false},{id:2,text:'できない',recommended:false}];
const run=(root,args,session='lead-session')=>new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,['bin/cos-answer.js','--cos-root',root,...args],{env:{...process.env,CLAUDE_CODE_SESSION_ID:session}});let stderr='';child.stderr.on('data',b=>stderr+=b);child.on('error',reject);child.on('close',code=>resolve({code,stderr}));
});
test('作業の表示と公開が作業本文・固定の選択肢・見出し情報を使う',async t=>{
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),work);
 const parsed=parseAsk(work);assert.equal(parsed.form,'work');assert.equal(parsed.paneOnly,false);assert.equal(parsed.question,'gh pr merge 1 を実行してください');assert.deepEqual(parsed.options,['済んだ','できない']);
 const result=await openAsk(f.args);assert.equal(result.code,'ok');assert.equal(result.open.form,'work');assert.equal(result.open.paneOnly,false);assert.deepEqual(result.open.options,options);
 assert.deepEqual(JSON.parse(await readFile(join(f.dir,'1.open.json'),'utf8')),result.open);
});
for(const [name,source,reason] of [
 ['選択肢節',work+'## 選択肢\n','作業に選択肢は書けません'],
 ['作業節なし',work.replace('## 作業','## 問い'),'問いが空か長すぎます'],
 ['長すぎる作業',work.replace('gh pr merge 1 を実行してください','あ'.repeat(2001)),'問いが空か長すぎます'],
 ['種類',work.replace('種類: 作業','種類: 手作業'),'種類を読めません'],
 ['本人',work.replace('種類: 作業','種類: 作業\n- 本人: ペイン'),'本人の指定を読めません'],
])test(`不正な作業を公開できない: ${name}`,async t=>{
 assert.deepEqual(parseAskContract(source),{ok:false,reason});const f=await setup(t);await writeFile(join(f.dir,'1.md'),source);assert.equal((await run(f.root,['open','DEMO-101','1'])).code,2);
});
test('見出し情報は最初の節より前だけ読み、表示では不正な本人指定も制限する',()=>{
 assert.equal(parseAsk(question.replace('- 依頼: 2','- 本人: ペイン\n- 依頼: 2')).paneOnly,true);
 const parsed=parseAskContract(question+'\n## 全文\n```text\n- 種類: 手作業\n- 本人: ペイン\n```');assert.equal(parsed.ok,true);assert.equal(parsed.value.form,'question');assert.equal(parsed.value.paneOnly,false);
 assert.equal(parseAskContract(question.replace('- 依頼: 2','- 種類: 問い\n- 依頼: 2')).value.form,'question');
});
for(const source of [question,work])test(`本人指定はboardとcosを拒否しleadをpaneとして記録: ${source===work?'作業':'問い'}`,async t=>{
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),source.replace('\n','\n- 本人: pane\n'));assert.equal((await openAsk(f.args)).code,'ok');
 for(const actor of [{role:'board',session:null},{role:'cos',session:'cos-session'}])assert.deepEqual(await putAnswer({...f.args,actor,choice:1}),{code:'invalid',reason:'pane_only'});
 const denied=await run(f.root,['put','DEMO-101','1','--choice','1'],'cos-session');assert.equal(denied.code,2);assert.match(denied.stderr,/pane_only: 本人が主担当の pane で直接答える問いです。CoS とボードからは記録できません/);
 assert.equal((await putAnswer({...f.args,choice:1})).answer.by,'pane');
});
test('作業は選択必須で、できない時には補足が必要',async t=>{
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),work);await openAsk(f.args);
 for(const [choice,note,reason] of [[null,'補足','作業には「済んだ」か「できない」を選んでください'],[2,' \n ','できない理由を補足に書いてください']])assert.deepEqual(await putAnswer({...f.args,choice,note}),{code:'invalid',reason});
 assert.equal((await putAnswer({...f.args,choice:1})).code,'ok');
});
test('できない理由を記録する',async t=>{
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),work);await openAsk(f.args);const result=await putAnswer({...f.args,choice:2,note:'権限がありません'});assert.equal(result.code,'ok');assert.equal(result.answer.note,'権限がありません');
});
test('openの任意項目と固定選択肢を検証し旧記録は回答できる',async t=>{
 const f=await setup(t);const {open}=await openAsk(f.args);
 for(const patch of [{form:'other'},{paneOnly:'true'},{form:'work'},{form:'work',options:[...options,{id:3,text:'他',recommended:false}]}])assert.equal(validateAnswerRecord({...open,...patch},'open'),false);
 assert.equal(validateAnswerRecord({...open,form:'work',options},'open'),true);
 delete open.form;delete open.paneOnly;assert.equal(validateAnswerRecord(open,'open'),true);await writeFile(join(f.dir,'1.open.json'),JSON.stringify(open));assert.equal((await putAnswer({...f.args,choice:1})).code,'ok');
});

test('CRLFの作業と本人指定を同じ見出し範囲で読む',()=>{
 const source=work.replace('- 種類: 作業','- 種類: 作業\n- 本人: pane').replaceAll('\n','\r\n');
 const parsed=parseAskContract(source);assert.equal(parsed.ok,true);assert.equal(parsed.value.form,'work');assert.equal(parsed.value.paneOnly,true);
 assert.equal(parseAsk(source).question,parsed.value.question);assert.equal(parseAsk(source).paneOnly,true);
});
test('空の作業本文は公開できない',async t=>{
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),work.replace('gh pr merge 1 を実行してください',''));
 assert.equal((await run(f.root,['open','DEMO-101','1'])).code,2);
 await assert.rejects(readFile(join(f.dir,'1.open.json')),{code:'ENOENT'});
});
test('本人制限より先に本文変更と公開IDの不一致を検査する',async t=>{
 const f=await setup(t),source=question.replace('\n','\n- 本人: pane\n');await writeFile(join(f.dir,'1.md'),source);await openAsk(f.args);
 const args={...f.args,actor:{role:'board',session:null},choice:1,expectOpenId:'different'};
 assert.deepEqual(await putAnswer(args),{code:'invalid',reason:'open_mismatch'});
 await writeFile(join(f.dir,'1.md'),source+'変更');assert.deepEqual(await putAnswer(args),{code:'invalid',reason:'ask_changed'});
});
