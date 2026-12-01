import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMarkdown, renderMarkdown} from '../public/markdown.js';

class Node {
  constructor(tag) { this.tagName=tag;this.children=[];this.textContent=''; }
  append(...nodes) { this.children.push(...nodes); }
}
const doc={createElement:tag=>new Node(tag)};
const all=node=>[node,...node.children.flatMap(all)];
const text=node=>node.textContent+node.children.map(text).join('');
const render=source=>renderMarkdown(parseMarkdown(source),doc);

test('A: 段落の手動改行を残し、三種類の文末と直後の空白を改行にする',()=>{
  const root=render('一行目\r\n二行目。  次です？\t最後? おしまい。');
  assert.equal(text(root),'一行目\n二行目。\n次です？\n最後?\nおしまい。');
});

test('A: 括弧の内側とインラインコード・リンクの中は切らない',()=>{
  const source='外（中。次「深い？続く」）後。次(中?続く)後。次『中。続く』後。`code? x。 y`。[文? 続き。](https://example.test/path?q=x)。終わり';
  const root=render(source);
  assert.equal(text(root),'外（中。次「深い？続く」）後。\n次(中?続く)後。\n次『中。続く』後。\ncode? x。 y。\n文? 続き。（example.test）。\n終わり');
  assert.equal(all(root).find(n=>n.tagName==='code').textContent,'code? x。 y');
  assert.equal(all(root).find(n=>n.tagName==='a').textContent,'文? 続き。');
});

test('A: 太字をまたぐ括弧と文末でも文の区切りを守る',()=>{
  assert.equal(text(render('（前**中。次**後）終わり。**続き。次**です。')),'（前中。次後）終わり。\n続き。\n次です。');
});

test('A: 太字の内側にあるコード・リンクも文の途中で切らない',()=>{
  const root=render('**前。`code? next。` [文? 次](https://example.test)。後**');
  assert.equal(text(root),'前。\ncode? next。 文? 次（example.test）。\n後');
  assert.equal(all(root).find(n=>n.tagName==='code')?.textContent,'code? next。');
  assert.equal(all(root).find(n=>n.tagName==='a')?.textContent,'文? 次');
});

test('A: li の文を区切り、名前付き項目は strong と字下げ本文にする',()=>{
  const root=render('- 担当: 一つ。 二つ？ 三つ\n- 項目：内容。続き\n- 通常の文。 次\n  - 子: 子の文。次');
  const items=all(root).filter(n=>n.tagName==='li');
  assert.equal(items[0].children[0].tagName,'strong');
  assert.equal(text(items[0].children[0]),'担当:');
  assert.equal(items[0].children[1].className,'markdown-list-body');
  assert.equal(text(items[0].children[1]),'一つ。\n二つ？\n三つ');
  assert.equal(text(items[1].children[0]),'項目：');
  assert.equal(text(items[2].children[0]),'通常の文。\n次');
  assert.equal(text(items[3].children[0]),'子:');
});

test('A: 名前は40文字までで、句点・URL・半角コロン後の空白なしを除く',()=>{
  for(const value of ['名'.repeat(40)+': 本文','名'.repeat(40)+'：本文']) {
    assert.equal(render('- '+value).children[0].children[0].children[0].tagName,'strong');
  }
  for(const value of ['名'.repeat(41)+': 本文','前。名前: 本文','https://example.test: 本文','https: //example.test','名前:本文']) {
    assert.ok(!all(render('- '+value)).some(n=>n.className==='markdown-list-body'),value);
  }
});

test('A: 名前判定はコード・リンクを壊さず、太字の名前の記号を表示しない',()=>{
  const root=render('- `key: value`\n- [項目: 説明](https://example.test)\n- **担当**: 本文。続き');
  const items=all(root).filter(n=>n.tagName==='li');
  assert.equal(items[0].children[0].tagName,'code');
  assert.equal(text(items[0]),'key: value');
  assert.equal(items[1].children[0].tagName,'a');
  assert.equal(text(items[2].children[0]),'担当:');
  assert.equal(text(items[2].children[1]),'本文。\n続き');
});

test('A: 表・コード・引用・見出し・全文以降は変えない',()=>{
  const raw='## 全文\r\nそのまま。 次\r\n- 名: 原文\r\n';
  const root=render('# 題。次\n\n|列|\n|---|\n|値。 次|\n\n> 引用。 次\n\n```text\nコード。 次\n```\n\n'+raw);
  for(const [tag,want] of [['h1','題。次'],['td','値。 次'],['blockquote','引用。 次'],['code','コード。 次\n']]) {
    assert.equal(text(all(root).find(n=>n.tagName===tag)),want);
  }
  assert.equal(all(root).filter(n=>n.tagName==='pre').at(-1).textContent,raw);
});

test('A: 改行や名前付き項目にHTMLを入れても文字として扱う',()=>{
  const root=render('<img src=x>。 次\n\n- <b>名</b>: <script>x</script>。次');
  assert.ok(!all(root).some(n=>['img','b','script'].includes(n.tagName)));
  assert.ok(text(root).includes('<b>名</b>:<script>x</script>。\n次'));
});
