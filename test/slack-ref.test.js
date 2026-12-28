import test from 'node:test';
import assert from 'node:assert/strict';
import {slackRecordId,slackRefIds} from '../src/parse/slack-ref.js';
const url='https://a-b.slack.com/archives/C01/p1798199591421519',id='C01:1798199591.421519';
test('発言のpermalinkだけを件IDにし、親のthread_tsは拾わない',()=>{
 const link=url+'?thread_ts=1234567890.123456&cid=C01';
 assert.equal(slackRecordId(url),id);assert.equal(slackRecordId(link),id);
 assert.deepEqual(slackRefIds('本文('+link+') '+url.replace('C01','D02')), [id,'D02:1798199591.421519']);
 assert.equal(slackRecordId('投稿 '+url),null);
 for(const bad of [url+'0',url.slice(0,-1),url.replace('.slack',''),url.replace('/archives','/files'),'1798199591.421519']){
  assert.equal(slackRecordId(bad),null);assert.deepEqual(slackRefIds(bad),[]);
 }
});
test('余分なパスは除き、リンクの囲み・句読点・クエリは許す',()=>{
 for(const suffix of ['-foo','.html',',abc','%20','~bar','/x'])assert.deepEqual(slackRefIds(url+suffix),[],suffix);
 for(const text of ['[投稿]('+url+')','<'+url+'|題>','（'+url+'）',url+'、次',url+'。',url+'.',url+', 次',url+'?thread_ts=1'])assert.deepEqual(slackRefIds(text),[id],text);
});
