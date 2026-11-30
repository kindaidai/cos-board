import test from 'node:test';
import assert from 'node:assert/strict';
import * as markdown from '../public/markdown.js';
import {questionBody} from '../public/question-body.js';
test('問いの題と期限は本文から省き、ほかのメタデータを記号なしでまとめる',()=>{
 const source='# ask/1 **相談**\n- 依頼: 1\n- 期限: 2026-12-01 12:00\n- 対象: DEMO-101\n- 前提: 確認済み\n\n## 問い\n本文\n## 全文\n# ask/9 原文\n- 期限: 原文\n';
 const result=questionBody(source,false);
 assert.deepEqual(result.metadata,['依頼 1 · 対象 DEMO-101 · 前提 確認済み']);
 assert.ok(!result.body.startsWith('# ask/1'));
 assert.ok(result.body.endsWith('## 全文\n# ask/9 原文\n- 期限: 原文\n'));
});
test('表示用の純粋な解析で太字とコードの記号を除き、コマンドの内容は残す',()=>{
 assert.equal(typeof markdown.parseDisplayInline,'function');
 const text='**確認** `git status` と **途中 `';
 const result=markdown.parseDisplayInline(text);
 assert.deepEqual(result.map(n=>[n.type,n.text]),[['strong','確認'],['text',' '],['code','git status'],['text',' と 途中 ']]);
 assert.equal(text,'**確認** `git status` と **途中 `');
 assert.deepEqual(markdown.parseDisplayInline('`! git diff`')[0],{type:'code',text:'! git diff'});
});
test('太字の中のコードも記号を表示せず、コピー対象のコードとして保つ',()=>{
 assert.equal(markdown.displayText('**`git status`**'),'git status');
 assert.deepEqual(markdown.parseDisplayInline('**`git status`**'),[{type:'strong',children:[{type:'code',text:'git status'}]}]);
});
