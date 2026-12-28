import test from 'node:test';
import assert from 'node:assert/strict';
import {requestSections} from '../src/parse/brief.js';

const iso=(...parts)=>new Date(...parts).toISOString();

test('依頼の見出しは、日時の後ろに題が付いていても読む', () => {
 const sections=requestSections('# x\n## 依頼 1（2026-12-28 11:01）\n本文1\n## 依頼 2（2026-12-28 12:30）閉じる前の片付け\nfoo/relay/1\n');
 assert.deepEqual(sections.map(({number,at})=>({number,at})),[
  {number:1,at:iso(2026,11,28,11,1)},{number:2,at:iso(2026,11,28,12,30)},
 ]);
 assert.match(sections[1].body,/foo\/relay\/1/);
 assert.doesNotMatch(sections[0].body,/foo/);
});

test('日時を読めない見出しも依頼として数え、時刻だけ null にする', () => {
 const sections=requestSections('## 依頼 3（未送信）閉じる前の片付け\na\n## 依頼 4 引き継ぎからの再開\nb\n## 依頼 5（2026-02-31 10:00）\nc\n## 依頼 6x\nd\n');
 assert.deepEqual(sections.map(({number,at})=>[number,at]),[[3,null],[4,null],[5,null]]);
});
