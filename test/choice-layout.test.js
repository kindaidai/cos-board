import test from 'node:test';
import assert from 'node:assert/strict';
import {choiceSize} from '../public/choice-layout.js';

for(const [texts,size] of [
  [[], 'short'], [['済んだ','できない'],'short'],
  [['字'.repeat(12)],'short'], [['字'.repeat(13)],'medium'],
  [['字'.repeat(40)],'medium'], [['短い','字'.repeat(41)],'long'],
  [['a'.repeat(24)],'short'], [['a'.repeat(25)],'medium'],
  [['｡ｶﾅﾟ'.repeat(6)],'short'], [['ｶ'.repeat(25)],'medium'],
])test(`選択肢の幅 ${texts.join('/') || '空'} → ${size}`,()=>{
  assert.equal(choiceSize(texts),size);
});
