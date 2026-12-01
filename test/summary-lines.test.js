import test from 'node:test';
import assert from 'node:assert/strict';
import {readAssets} from '../src/io/read-sources.js';
const mod=await import('../public/summary-lines.js').catch(()=>({}));

test('B: 二つ以上のラベルで改行し、前置きと全ラベルを残す',()=>{
  assert.equal(typeof mod.summaryLines,'function');
  assert.deepEqual(mod.summaryLines('【札】聞かれたこと: 方針 聞いていること：状況 問い: 問 答え：答 回答: 応答 結論：可 注意: 留意 根拠：資料 理由: 理由 次：実行'),
    ['【札】聞かれたこと: 方針','聞いていること：状況','問い: 問','答え：答','回答: 応答','結論：可','注意: 留意','根拠：資料','理由: 理由','次：実行']);
});

test('B: ラベルなし・一つだけなら空白やハイフンも変更しない',()=>{
  assert.equal(typeof mod.summaryLines,'function');
  for(const text of ['普通の文。 続き','問い: 一つ - 二つ','  結論：そのまま  ']) {
    assert.deepEqual(mod.summaryLines(text),[text]);
  }
  assert.deepEqual(mod.summaryLines(''),[]);
});

test('B: 分割後の空白付きハイフンを箇条書きにし単語内のハイフンは残す',()=>{
  assert.equal(typeof mod.summaryLines,'function');
  const source='結論: 準備 - first-item - 二つ 次： - 実行 - 確認';
  assert.deepEqual(mod.summaryLines(source),['結論: 準備','• first-item','• 二つ','次：','• 実行','• 確認']);
  assert.equal(source,'結論: 準備 - first-item - 二つ 次： - 実行 - 確認');
});

test('B: HTMLやMarkdownは純粋な文字列として保持する',()=>{
  assert.equal(typeof mod.summaryLines,'function');
  assert.deepEqual(mod.summaryLines('問い: <script>x</script> 回答: **安全** `text`'),['問い: <script>x</script>','回答: **安全** `text`']);
});

test('B: 新しい分割モジュールが配信資産に含まれる',async()=>{
  const assets=await readAssets();
  assert.equal(assets['/summary-lines.js']?.type,'text/javascript; charset=utf-8');
  const loaded=await import('data:text/javascript,'+encodeURIComponent(assets['/summary-lines.js'].body));
  assert.deepEqual(loaded.summaryLines('問い: 一つ 回答: 二つ'),['問い: 一つ','回答: 二つ']);
});

test('B: 語の途中のラベル（目次: など）では切らない',()=>{
  assert.deepEqual(mod.summaryLines('結論: 可 目次: 一覧 注意: 留意'),['結論: 可 目次: 一覧','注意: 留意']);
  assert.deepEqual(mod.summaryLines('目次: 一覧 結論: 可'),['目次: 一覧 結論: 可']);
});
