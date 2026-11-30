import test from 'node:test';
import assert from 'node:assert/strict';
import {prFromUrl,prsFromSources} from '../src/parse/pr.js';
const base='https://github.com/example/demo/pull/';
const expected=number=>({label:'demo#'+number,url:base+number});
test('PRの番号の後ろは日本語・括弧・英字など数字以外なら番号までを拾う',()=>{
 for(const suffix of ['を確認','（確認）','【確認】','「確認」','確認済み。','abc','?q=x','/files','#discussion','_text','！','。']){
  assert.deepEqual(prsFromSources([],base+'123'+suffix),[expected(123)],suffix);
 }
});
test('PRの番号は1から7桁で、8桁以上を途中で切らない',()=>{
 for(const number of ['1','1234567']){assert.deepEqual(prsFromSources([],base+number+'を確認'),[expected(number)]);assert.deepEqual(prFromUrl(base+number),expected(number));}
 for(const number of ['0','01','12345678','123456789']){assert.deepEqual(prsFromSources([],base+number+'を確認'),[]);assert.equal(prFromUrl(base+number),null);}
 assert.deepEqual(prsFromSources(['demo#12345678'],'',{demo:base}),[]);
});
test('ホストやパスの制限と重複除去を維持する',()=>{
 for(const source of ['https://evil.example/'+base+'123','javascript:'+base+'123','https://github.com.evil/example/demo/pull/123','https://github.com/example/demo/issues/123'])assert.deepEqual(prsFromSources([],source+'確認'),[]);
 assert.deepEqual(prsFromSources(['demo#123'],base+'123確認 '+base+'123（済）',{demo:base}),[expected(123)]);
});
