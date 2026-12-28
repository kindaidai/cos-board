import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,symlink,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createOnce,checkWritable,readAskRecords} from '../src/answer/store.js';
import {parseAskContract} from '../src/answer/ask-contract.js';
import {askState,heartbeatAlive} from '../src/answer/state.js';
import * as ops from '../src/answer/operations.js';
import {question,setup} from './answer-helpers.js';
test('契約解析は全文・8択・日本時間を保持し、不正な選択肢と期限を拒む',()=>{
 const parsed=parseAskContract(question);assert.equal(parsed.ok,true);assert.equal(parsed.value.question,'質問\n\n全文も保持');assert.equal(parsed.value.deadline,'2026-12-01T00:00:00.000Z');assert.equal(parsed.value.options[0].recommended,true);
 const prefix='# ask/1 題\n## 問い\n問\n## 選択肢\n';
 assert.equal(parseAskContract(prefix+Array.from({length:8},(_,i)=>`${i+1}. ${'長'.repeat(150)}`).join('\n')).value.options[7].text.length,150);
 assert.deepEqual(parseAskContract(prefix+'- 一\n* 二\n+ 三').value.options.map(o=>o.id),[1,2,3]);
 for(const choices of ['1. 一','1. 一\n3. 二','1. 一\n- 二','1. 一\n2. 二\n本文',Array.from({length:9},(_,i)=>`${i+1}. 選択`).join('\n'),'1. '+ '長'.repeat(501)+'\n2. 二'])assert.equal(parseAskContract(prefix+choices).ok,false,choices);
 for(const text of [question.replace('2026-12-01','2026-02-30'),question.replace('09:00','25:00'),question.replace('質問\n\n全文も保持',''),question.replace('選ぶ','長'.repeat(201))])assert.equal(parseAskContract(text).ok,false);
});
test('createOnce は20競合で1つだけ公開し、0600と一時ファイルの後始末を保証する',async t=>{
 const {dir}=await setup(t);const result=await Promise.all(Array.from({length:20},(_,i)=>createOnce(dir,'once.json',{i})));
 assert.equal(result.filter(r=>r.created).length,1);assert.ok(JSON.parse(await readFile(join(dir,'once.json'))));assert.equal((await stat(join(dir,'once.json'))).mode&0o777,0o600);assert.ok(!(await readdir(dir)).some(n=>n.startsWith('.tmp-')));
});
test('書き込み検査はリンクと別所有者を拒む',async t=>{
 const {root,dir}=await setup(t);await assert.rejects(checkWritable(root,'DEMO-101',{uid:process.getuid()+1}));
 await rm(dir,{recursive:true});await mkdir(join(root,'target'));await symlink(join(root,'target'),dir);await assert.rejects(checkWritable(root,'DEMO-101'));assert.deepEqual(await readdir(join(root,'target')),[]);
});
test('操作は一度だけ記録し、認証・改変・旧経路・受領と適用を検査する',async t=>{
 const {root,dir,args}=await setup(t);
 assert.equal((await ops.putAnswer({...args,choice:1})).reason,'not_open');
 assert.equal((await ops.openAsk({...args,actor:{role:'lead',session:'other'}})).code,'forbidden');
 assert.equal((await ops.openAsk(args)).code,'ok');assert.equal((await ops.openAsk(args)).code,'already');
 assert.equal((await ops.putAnswer({...args,choice:1,expectOpenId:randomUUID()})).reason,'open_mismatch');
 assert.equal((await ops.putAnswer({...args,choice:9})).code,'invalid');assert.equal((await ops.putAnswer({...args,choice:null,note:' '})).code,'invalid');
 await writeFile(join(dir,'1.md'),question+'変更');assert.equal((await ops.putAnswer({...args,choice:1})).reason,'ask_changed');await writeFile(join(dir,'1.md'),question);
 const put=await ops.putAnswer({...args,choice:1,note:' \r\n秘密\t内容\u0000 '});assert.equal(put.code,'ok');assert.equal(put.answer.by,'pane');assert.equal(put.answer.note,'秘密 内容');
 assert.equal((await ops.putAnswer({...args,choice:2})).answer.answerId,put.answer.answerId);
 const cos={...args,actor:{role:'cos',session:'cos-session'}};
 assert.equal((await ops.cleanup(cos)).code,'invalid');assert.equal((await ops.markApplied(args)).code,'invalid');
 assert.equal((await ops.ackAnswer(args)).code,'ok');assert.equal((await ops.ackAnswer(args)).code,'already');assert.equal((await ops.cleanup(cos)).code,'invalid');
 assert.equal((await ops.markApplied(args)).applied.abandoned,false);assert.equal((await ops.cleanup(cos)).code,'ok');
 assert.equal((await ops.pending(root,'DEMO-101')).length,0);assert.ok((await readdir(dir)).includes('1.answer.json'));
 await writeFile(join(dir,'2.md'),question.replace('ask/1','ask/2'));await writeFile(join(dir,'../brief.md'),'# ask/2 への答え\n既存');assert.equal((await ops.openAsk({...args,ask:2})).code,'invalid');
});
test('記録の破損・参照違い・孤立 ack・0付きの名前を検出する',async t=>{
 const {root,dir,args}=await setup(t);await ops.openAsk(args);await ops.putAnswer({...args,choice:1});
 const path=join(dir,'1.answer.json'),answer=JSON.parse(await readFile(path));await writeFile(path,JSON.stringify({...answer,openId:randomUUID()}));assert.ok((await readAskRecords(root,args.id))[0].error);
 await writeFile(path,JSON.stringify(answer));await ops.ackAnswer(args);const ackPath=join(dir,'1.ack.json');const ack=JSON.parse(await readFile(ackPath));await writeFile(ackPath,JSON.stringify({...ack,answerId:randomUUID()}));assert.ok((await readAskRecords(root,args.id))[0].error);
 await rm(path);assert.ok((await readAskRecords(root,args.id))[0].error);await writeFile(path,'{');assert.ok((await readAskRecords(root,args.id))[0].error);await writeFile(join(dir,'001.md'),'');assert.equal((await readAskRecords(root,args.id))[0].ambiguous,true);
});
test('取り下げ・打ち切り・CoS と board の回答、および状態とheartbeat',async t=>{
 const {root,dir,args}=await setup(t);await ops.openAsk(args);const withdrawn=await ops.withdrawAsk({...args,reason:'中止'});assert.equal(withdrawn.code,'ok');assert.equal(askState((await readAskRecords(root,args.id))[0]),'withdrawn');assert.equal((await ops.withdrawAsk({...args,reason:'再度'})).code,'already');
 for(const [n,actor,by] of [[2,{role:'cos',session:'cos-session'},'cos'],[3,{role:'board',session:null},'board']]){await writeFile(join(dir,`${n}.md`),question);await ops.openAsk({...args,ask:n});assert.equal((await ops.putAnswer({...args,ask:n,actor,choice:null,note:'自由記述'})).answer.by,by);}
 const a={...args,ask:2};assert.equal((await ops.abandonAnswer({...a,reason:'打切'})).code,'invalid');await ops.ackAnswer(a);assert.equal((await ops.abandonAnswer({...a,reason:'打切'})).applied.reason,'打切');assert.equal(askState((await readAskRecords(root,args.id)).find(r=>r.number===2)),'applied');
 const now=Date.now();assert.equal(heartbeatAlive({session:'x',at:new Date(now-6000).toISOString()},'x',now),true);assert.equal(heartbeatAlive({session:'x',at:new Date(now-6001).toISOString()},'x',now),false);assert.equal(heartbeatAlive({session:'y',at:new Date(now).toISOString()},'x',now),false);
 for(const [record,expected] of [[{error:'bad'},'error'],[{},'waiting'],[{answer:{}},'answered'],[{answer:{},ack:{}},'acked'],[{answer:{},ack:{},applied:{}},'applied']])assert.equal(askState(record),expected);
});

test('linkする前は宛先が存在せず、公開する内容は書き終わっている',async t=>{
 const fs=(await import('node:fs/promises')).default;const {syncBuiltinESMExports}=await import('node:module');const {dir}=await setup(t);const original=fs.link;let observed=false;
 t.mock.method(fs,'link',async(source,target)=>{if(target===join(dir,'complete.json')){observed=true;await assert.rejects(fs.lstat(target),{code:'ENOENT'});assert.deepEqual(JSON.parse(await fs.readFile(source,'utf8')),{message:'全文'});}return original(source,target);});
 syncBuiltinESMExports();t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
 await createOnce(dir,'complete.json',{message:'全文'});assert.equal(observed,true);
});
test('書き込み途中の失敗でも一時ファイルを残さない',async t=>{
 const fs=(await import('node:fs/promises')).default;const {syncBuiltinESMExports}=await import('node:module');const {dir}=await setup(t);
 t.mock.method(fs,'link',async()=>{throw new Error('書けません');});syncBuiltinESMExports();t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
 await assert.rejects(createOnce(dir,'failed.json',{value:1}),/書けません/);assert.ok(!(await readdir(dir)).some(n=>n.startsWith('.tmp-')));
});
test('解決済みの記録をキャッシュから返す間はファイルを開かない',async t=>{
 const fs=(await import('node:fs/promises')).default;const {syncBuiltinESMExports}=await import('node:module');const {createRecordCache}=await import('../src/answer/store.js');const {root,args}=await setup(t);
 await ops.openAsk(args);await ops.putAnswer({...args,choice:1});await ops.ackAnswer(args);await ops.markApplied(args);
 const cache=createRecordCache();await readAskRecords(root,args.id,{cache});const original=fs.open;let reads=0;
 t.mock.method(fs,'open',async(...args)=>{reads++;return original(...args);});syncBuiltinESMExports();t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
 await readAskRecords(root,args.id,{cache});assert.equal(reads,0);
 await readAskRecords(root,args.id);assert.equal(reads,4);
});

const oldQuestion=question.replace(/^- 件:.*\n/m,'');
const missing='件がありません。最初の見出し（## ）より前に『- 件: <誰の・何の件か>』を 1 行書いてください（例: 谷口さんの依頼: 赤のサンクスカードの当選者に 3,000pt を配る）';
for(const [name,source,reason] of [
 ['なし',oldQuestion,missing],
 ['空',oldQuestion.replace('- 依頼','- 件:　\n- 依頼'),missing],
 ['本文だけ',oldQuestion.replace('質問','質問\n- 件: 本文'),missing],
 ['101字',oldQuestion.replace('- 依頼','- 件: '+'🍎'.repeat(101)+'\n- 依頼'),'件が長すぎます（100 字まで）'],
])test('件の検査（'+name+'）では読み取りを許し新規公開を断る',async t=>{
 const {dir,args}=await setup(t);
 assert.equal(parseAskContract(source).ok,true);
 await writeFile(join(dir,'1.md'),source);
 assert.deepEqual(await ops.openAsk(args),{code:'invalid',reason});
});
test('件は100コードポイントまで。記録には足さず、再公開時は件を検査しない',async t=>{
 const {dir,args}=await setup(t);
 await writeFile(join(dir,'1.md'),oldQuestion.replace('- 依頼','- 件：　'+'🍎'.repeat(100)+' \n- 依頼'));
 assert.equal((await ops.openAsk(args)).code,'ok');
 assert.equal('subject' in JSON.parse(await readFile(join(dir,'1.open.json'),'utf8')),false);
 await writeFile(join(dir,'1.md'),oldQuestion);
 assert.equal((await ops.openAsk(args)).code,'already');
});

for(const action of ['回答','取り下げ'])test('件なしで公開済みの問いを読み直して'+action+'できる',async t=>{
 const {dir,args}=await setup(t);
 const {open}=await ops.openAsk(args);
 await writeFile(join(dir,'1.md'),oldQuestion);
 await writeFile(join(dir,'1.open.json'),JSON.stringify({...open,askSha256:ops.hashAsk(oldQuestion)}));
 assert.equal((await ops.openAsk(args)).code,'already');
 const result=action==='回答'?await ops.putAnswer({...args,choice:1}):await ops.withdrawAsk({...args,reason:'解決済み'});
 assert.equal(result.code,'ok');
});
