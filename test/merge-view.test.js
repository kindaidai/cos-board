import test from 'node:test';
import assert from 'node:assert/strict';
import * as view from '../public/turn-view.js';
import {buttons} from './one-tap-helpers.js';
import {showBoard,row} from './asks-dom-helper.js';
const merge={urls:['https://github.com/o/r/pull/1'],auto:true};
const rows=[1,2,3].map(n=>({...row(n),category:'merge',merge:n===3?{...merge,auto:false,blocked:{reason:'手動'}}:merge}));
test('自動だけを先頭の札にまとめ、元の行を変えない',()=>{
  const grouped=view.groupMergeTurns([...rows,{...rows[0],paneOnly:true},{...rows[1],merge:{...merge,urls:[]}}]);
  assert.equal(grouped.length,4);
  assert.deepEqual(grouped[0].others,[rows[1]]);
  assert.equal(rows[0].others,undefined);
});
test('見出しと絞り込みは行数で、残りの札から全文を開ける',async t=>{
  const {nodes,doc}=await showBoard(t,{turns:rows});
  assert.match(nodes.turns.textContent,/あなたの番 2 件/);
  assert.match(nodes.turns.textContent,/マージ 2/);
  assert.match(nodes.turns.textContent,/自動では閉じません: 手動/);
  assert.match(nodes.turns.textContent,/ボードが自動で「済んだ」/);
  assert.equal(doc.title,'(2) CoS ボード');
  buttons(nodes.turns).find(b=>b.textContent==='【cos-2】').click();
  assert.equal(nodes.detail.open,true);
  assert.match(nodes['detail-body'].textContent,/全文 cos-2/);
});
