import test from 'node:test';
import assert from 'node:assert/strict';
import * as helpers from './answer-helpers.js';
test('条件待ちは条件の値を返し、一時的な未作成を再試行する',async()=>{
 assert.equal(typeof helpers.waitUntil,'function');let calls=0;
 const value=await helpers.waitUntil(()=>{if(++calls===1)throw Object.assign(Error(),{code:'ENOENT'});return calls>=3?'ready':null;});assert.equal(value,'ready');assert.equal(calls,3);
});
test('条件が満たされない場合は期限内に理由付きで失敗する',async()=>{
 assert.equal(typeof helpers.waitUntil,'function');await assert.rejects(helpers.waitUntil(()=>false,{timeoutMs:20}),/条件.*待ち/);
});
