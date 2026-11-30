import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const parser = await import('../src/parse/skill-section.js').catch(() => null);
const fixture = readFileSync(new URL('./fixtures/chief-of-staff.md', import.meta.url), 'utf8');
import { SYNC_SECTION_SHA256 as expected } from '../src/contract.js';
// fixture の判定部分は実物の SKILL.md と同じ本文にし、契約のハッシュと一致させる
function hash(text) {
  assert.ok(parser, '節ハッシュの解析が未実装');
  return parser.hashSyncSection(text);
}
test('同期節の判定部分は見出しと末尾の改行を含め契約のハッシュと一致する', () => {
  assert.deepEqual(hash(fixture), {value:expected, errors:[]});
  assert.equal(hash(fixture.replace('対象外', '対象外の変更')).value, expected);
  assert.equal(hash(fixture.replace('## 2. 次の節\n対象外', '## 9. 変更\n後続の変更')).value, expected);
  assert.equal(hash(fixture.slice(0, fixture.indexOf('## 2. 次の節'))).value, expected);
});
test('同期節内の変更は検出し、見出しが無い場合はエラーにする', () => {
  assert.notEqual(hash(fixture.replace('全件の同期', '全件の変更')).value, expected);
  const result = hash('# 同期節なし\n## 2. 次の節\n');
  assert.equal(result.value, null); assert.ok(result.errors.length);
});

test('1-1と1-2をハッシュから外し、判定部分の変更だけを検出する', async () => {
  const {createHash}=await import('node:crypto');
  const prefix='## 1. 同期する\n判定表の行\n\n';
  const digest=createHash('sha256').update(prefix).digest('hex');
  const text='# 対象外\n'+prefix+'### 1-1. 見張り\n元の説明\n### 1-2. 中継\n元の説明\n## 2. 対象外\n';
  assert.equal(hash(text).value,digest);
  assert.equal(hash(text.replaceAll('元の説明','更新した説明')).value,digest);
  assert.notEqual(hash(text.replace('判定表の行','判定表を変更')).value,digest);
});
test('1-1が同期節内に無ければ節全体を使い、CRLFや末尾空行を保つ', async () => {
  const {createHash}=await import('node:crypto');
  for(const prefix of ['## 1. 同期する\n判定\n\n','## 1. 同期する\r\n判定\r\n\r\n']) {
    const digest=createHash('sha256').update(prefix).digest('hex');
    assert.equal(hash(prefix).value,digest);
    assert.equal(hash(prefix+'## 2. 対象外\n### 1-1. ここは対象外\n').value,digest);
    assert.equal(hash(prefix+'### 1-1. 見張り\n後続\n').value,digest);
  }
});
