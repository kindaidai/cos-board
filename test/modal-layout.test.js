import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readAssets} from '../src/io/read-sources.js';
import {httpFixture} from './one-tap-helpers.js';

const css=await readFile(new URL('../public/board.css',import.meta.url),'utf8');
const rules=(selector,source=css)=>[...source.matchAll(/([^{}]+)\{([^{}]+)\}/g)]
  .filter(([,selectors])=>selectors.split(',').some(s=>s.trim()===selector))
  .map(([,_,body])=>body).join(';');
const media=query=>css.split('@media '+query+' {').slice(1).map(block=>block.split('@media')[0]).join('\n');
test('実サーバーが choice-layout.js を配信する',async t=>{
  const {send}=await httpFixture(t,{assets:await readAssets()});
  assert.equal((await send('/choice-layout.js')).status,200);
});
test('本文・参照の後に空の操作欄を実行順で置き、送信帯は外に置く',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  const dialog=html.split('<dialog id="detail"')[1].split('</dialog>')[0];
  const ids=['permission-actions','work-run','pane-send-form','answer-form'];
  assert.deepEqual([...dialog.matchAll(/id="([^"]+)"/g)].map(m=>m[1]),
    ['detail-header','detail-subject','detail-title','detail-subtitle','detail-stale','detail-body','detail-ticket','detail-rail',...ids,'answer-actions']);
  assert.match(dialog,/<div id="detail-rail"[^>]*><div id="permission-actions"[^>]*><\/div><div id="work-run"><\/div><form id="pane-send-form"[^>]*><\/form><form id="answer-form"[^>]*><\/form><\/div>\s*<div id="answer-actions"[^>]*><\/div>\s*$/);
});
test('フォームの右寄せと全文の折り畳みを廃止する',()=>{
  assert.doesNotMatch(rules('#detail form'),/text-align:\s*right/);
  assert.doesNotMatch(css,/\.question-full/);
});
test('選択肢の最長幅で列を決める',()=>{
  for(const [size,width] of [['short','8em'],['medium','18em'],['long','minmax(0,1fr)']])
    assert.ok(rules(`.answer-choices[data-size="${size}"]`).includes(width));
});
test('スマホの送信帯は空の通知を畳み、長い通知を帯内でスクロールする',()=>{
  const mobile=media('(max-width:700px)');
  const message=rules('#answer-actions .answer-message',mobile);
  assert.match(message,/max-height:\s*25dvh/);
  assert.match(message,/overflow:\s*auto/);
  assert.match(message,/flex-basis:\s*100%/);
  assert.match(rules('#answer-actions .answer-message:empty',mobile),/display:\s*none/);
});
test('スマホのスクロール先は固定見出しと安全領域の下に置く',()=>{
  assert.match(rules('#detail',media('(max-width:700px)')),/scroll-padding-block:\s*calc\(90px \+ env\(safe-area-inset-top\)\)/);
});
test('701〜899pxでは参照を15dvhに抑えて本文を残す',()=>{
  const middle=media('(min-width:701px) and (max-width:899px)');
  assert.match(rules('#detail:not(:has(#detail-body:empty)) #detail-ticket',middle),/max-height:\s*15dvh/);
});
test('900px以上の操作付きモーダルは2列',()=>{
  assert.match(rules('#detail[open]:has(#detail-rail > :not(:empty))',media('(min-width:900px)')),/grid-template-columns:\s*minmax\(0,1fr\) clamp\(300px,32vw,440px\)/);
});
test('操作欄をまとめてスクロールしスマホでは本文に続ける',()=>{
  assert.match(rules('#detail-rail'),/max-height:\s*50dvh/);
  assert.match(rules('#detail-rail'),/overflow:\s*auto/);
  assert.match(rules('#detail-rail',media('(max-width:700px)')),/display:\s*contents/);
});
test('701px以上では題の重複を隠し注意書きを固定する',()=>{
  const wide=media('(min-width:701px)');
  assert.match(rules('.detail-full-title',wide),/display:\s*none/);
  const warning=rules('#answer-form small',wide);
  for(const rule of ['position:sticky','top:0','background:var(--surface)'])assert.ok(warning.includes(rule));
});
