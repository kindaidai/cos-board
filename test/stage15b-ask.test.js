import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setup,question} from './answer-helpers.js';
import {openAsk,hashAsk} from '../src/answer/operations.js';
import {parseAskContract} from '../src/answer/ask-contract.js';
import {taskAsks} from '../src/judge/task-asks.js';
const reason='本人の印は、最初の見出し（## ）より前に『- 本人: pane』と書いてください';
const header=line=>question.replace('- 依頼: 2',line+'\n- 依頼: 2');
const work='# ask/1 作業\n- 種類: 作業\n## 作業\n確認する\n';
for(const [name,source] of [
 ['星印',header('* 本人: pane')],['プラス',header('+ 本人: pane')],['強調',header('- **本人**: pane')],['箇条書きなし',header('本人: pane')],
 ['全角空白',header('-　本人: pane')],['引用',header('> - 本人: pane')],['問いの中',question.replace('質問','- 本人: pane\n質問')],
 ['末尾',question+'## 補足\n- 本人: pane\n'],['作業の中',work+'- 本人: pane\n']
])test(`本人の印の誤記を公開前に拒否する: ${name}`,async t=>{
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),source);assert.deepEqual(await openAsk(f.args),{code:'invalid',reason});
 await assert.rejects(readFile(join(f.dir,'1.open.json')),{code:'ENOENT'});
});
test('正しい本人の見出し行は従来どおり公開できる',()=>{
 const parsed=parseAskContract(header('- 本人: pane'));assert.equal(parsed.ok,true);assert.equal(parsed.value.paneOnly,true);
 assert.equal(parseAskContract(header('- 本人: ペイン')).reason,'本人の指定を読めません');
});
for(const marker of ['```','~~~~'])test(`コードフェンス内の本人印は説明の例として扱う: ${marker}`,()=>{
 const parsed=parseAskContract(question+'## 例\n'+marker+'text\n- 本人: pane\n'+marker+'\n');assert.equal(parsed.ok,true);assert.equal(parsed.value.paneOnly,false);
});
test('コードフェンスの外にある全角空白と引用・強調つきの印も拒否する',()=>{
 assert.deepEqual(parseAskContract(question+'## 例\n```\n- 本人: pane\n```\n　> *　**本人**： pane\n'),{ok:false,reason});
});
test('公開済みのformは旧openを含め記録だけで決まり、公開前だけ原文を使う',()=>{
 const asks=records=>taskAsks({asks:{kind:'list',files:[{name:'1.md',source:{kind:'text',text:work},sha256:hashAsk(work)}]},records,brief:{kind:'text',text:''},state:{requestsTrusted:true,requests:[]}}).asks[0];
 assert.equal(asks([]).form,'work');assert.equal(asks([{number:1,open:{options:[],request:null}}]).form,'question');
 assert.equal(asks([{number:1,open:{form:'work',options:[],request:null}}]).form,'work');
 assert.equal(asks([{number:1,open:{form:'question',options:[],request:null}}]).form,'question');
});

test('引用の外へ出た本人印を引用内のコードフェンスで隠せない',()=>{
 const source=question+'## 説明\n> ```\n\n- 本人: pane\n';
 assert.deepEqual(parseAskContract(source),{ok:false,reason});
});
test('引用内のコード例は許可し通常フェンス内の引用記号で早く閉じない',()=>{
 for(const example of ['> ```\n> - 本人: pane\n> ```\n','```\n> ```\n- 本人: pane\n```\n','> > ~~~~\n> > - 本人: pane\n> > ~~~~\n'])assert.equal(parseAskContract(question+'## 説明\n'+example).ok,true,example);
});
