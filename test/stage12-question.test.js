import test from 'node:test';
import assert from 'node:assert/strict';
const module=await import('../public/question-body.js').catch(()=>({}));
test('題とメタデータをまとめ、ボタンがあるときだけ選択肢の節を外す',()=>{
 assert.equal(typeof module.questionBody,'function');
 const source='# ask/1 題\n- 依頼: 3\n- 期限: 明日\n- 対象: DEMO-101\n- 前提: 確認\n## 問い\n**本文**\n## 選択肢\n1. A\n2. B\n## 判断の材料\n材料\n## 全文\n## 選択肢\n- 依頼: 原文\n';
 const result=module.questionBody(source,true);
 assert.deepEqual(result.metadata,['依頼 3 · 対象 DEMO-101 · 前提 確認']);
 assert.equal(result.body,'## 問い\n**本文**\n## 判断の材料\n材料\n## 全文\n## 選択肢\n- 依頼: 原文\n');
 assert.ok(module.questionBody(source,false).body.includes('1. A'));
});
test('先頭のdiffにあるメタデータ風の行も原文のまま残す',()=>{
 const source='```diff\n- 依頼: 変更前\n+ 依頼: 変更後\n```\n';
 assert.deepEqual(module.questionBody(source,true),{metadata:[],body:source});
});
test('選択肢節の下位見出しもボタン表示時には本文に重ねない',()=>{
 const result=module.questionBody('## 選択肢\n1. A\n### 補足\n説明\n## 次\n本文',true);
 assert.equal(result.body,'## 次\n本文');
});

test('件は見出しに出すので本文には重ねず、本文と全文の中の行は残す',()=>{
 const result=module.questionBody('# ask/1 題\n- 件: 誰の件\n## 問い\n- 件: 本文\n## 全文\n- 件: 送る文\n',true);
 assert.equal(result.body,'## 問い\n- 件: 本文\n## 全文\n- 件: 送る文\n');
});
