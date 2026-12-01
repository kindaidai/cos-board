import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as pr from '../src/parse/pr.js';
import * as ask from '../src/parse/ask.js';
const a='https://github.com/example/demo-backend/pull/12', b='https://github.com/other/demo-backend/pull/12', c='https://github.com/example/frontend/pull/13';
const text=(title,body,kind='作業')=>`# ask/1 ${title}\n- 種類: ${kind}\n\n## 作業\n${body}`;
test('merge ask selects exactly one matching label or number, otherwise first URL',()=>{
  assert.equal(ask.mergeAskPr(text('[マージ] demo-backend#12',`${c}\n${a}`)),a);
  assert.equal(ask.mergeAskPr(text('[マージ] alias#12',`${c}\n${a}`)),a);
  assert.equal(ask.mergeAskPr(text('[マージ] demo-backend#12',`${a}\n${b}`)),null);
  assert.equal(ask.mergeAskPr(text('[マージ] alias#12',`${a}\n${b}`)),null);
  assert.equal(ask.mergeAskPr(text('[マージ] 整理',`${c}\n${a}`)),c);
  assert.equal(ask.mergeAskPr(text('[マージ] absent#99',a)),null);
  assert.equal(ask.mergeAskPr(text('[マージ] 整理',a,'問い')),null);
  assert.equal(ask.mergeAskPr(text('整理',a)),null);
});
test('PR helpers retain strict validation and ordered deduplication',()=>{
  assert.deepEqual(pr.prParts(a),{owner:'example',repo:'demo-backend',number:12});
  assert.equal(pr.prParts(a+'?bad'),null);
  assert.deepEqual(pr.prUrlsIn(`${c} ${a} ${c}`),[c,a]);
  assert.deepEqual(pr.prsFromSources(['demo-backend#12'],c,{'demo-backend':'https://github.com/example/demo-backend/pull/'}).map(p=>p.url),[a,c]);
  assert.deepEqual(pr.prsFromSources([],a,{}, {first:[c,'invalid'],last:[b,c]}).map(p=>p.url),[c,a,b]);
  assert.equal(pr.prsFromSources([],Array.from({length:8},(_,i)=>a.replace('/12',`/${i+1}`)).join(' ')).length,5);
});
