import test from 'node:test';import assert from 'node:assert/strict';
const api=await import('../src/server/pair-code.js').catch(()=>null);
test('登録コードは正規化して一度だけ同期的に消費する',()=>{
  assert.ok(api,'pair-code の実装が必要');let now=0;const codes=api.createPairCodes({now:()=>now});
  const first=codes.issue();assert.match(first.code,/^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}$/);assert.equal(first.expiresAt,'1970-01-01T00:05:00.000Z');
  assert.equal(codes.consume(first.code.toLowerCase().replace('-','  ')),true);assert.equal(codes.consume(first.code),false);
  const old=codes.issue();const current=codes.issue();assert.equal(codes.consume(old.code),false);assert.equal(codes.consume(current.code),true);
  const expired=codes.issue();now=300000;assert.equal(codes.consume(expired.code),false);
});
test('5 回の失敗と revoke は発行済みコードを消す',()=>{
  assert.ok(api);const codes=api.createPairCodes({now:()=>0}),first=codes.issue();
  for(let i=0;i<5;i++)assert.equal(codes.consume('bad'),false);assert.equal(codes.consume(first.code),false);
  const second=codes.issue();codes.clear();assert.equal(codes.consume(second.code),false);
});
