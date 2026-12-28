import test from 'node:test';
import assert from 'node:assert/strict';
import * as requests from '../src/judge/current-request.js';

const work = (number, delivery='送信済み') => ({number, delivery, summary:'作業'});
const cleanup = (number, delivery) => ({...work(number, delivery), summary:'閉じる前の片付け（自動）'});
const first = [work(1), cleanup(2)];
const extra = [...first, work(3)];
const again = [...extra, cleanup(4)];
for (const [name, rows, expected, states=[], trusted=true, errors=[]] of [
  ['片付けまで', first, null],
  ['作業のみ', [work(1)], null],
  ['追加作業を送信済み', extra, 3],
  ['追加作業が未送信', [...first, work(3,'未送信')], 3],
  ['追加作業を取り消し', [...first, work(3,'取り消し')], null],
  ['最初の片付けを取り消し', [cleanup(1,'取り消し'), work(2)], null],
  ['依頼表が不確か', extra, null, [], false],
  ['再度の片付けが未送信', [...extra, cleanup(4,'未送信')], 4],
  ['再度の片付けが送信中', [...extra, cleanup(4,'送信中')], 4],
  ['再度の片付けが進行中', again, 4, ['working']],
  ['再度の片付けが完了', again, null, ['done']],
  ['完了後の note は無視', again, null, ['done','note']],
  ['自動の片付けだけが追加された', [...first, cleanup(3,'未送信')], null],
  ['報告が不確かなら完了扱いしない', again, 4, ['done'], true, ['不正']],
  ['受領済みの片付けが完了', [...extra, cleanup(4,'受領済み')], null, ['done']],
  ['完了後に作業へ戻った', again, 4, ['done','working']],
  ['片付けは完了したが追加作業が未送信', [...first, work(3,'未送信'), cleanup(4)], 3, ['done']],
  ['片付けは完了したが追加作業が送信中', [...first, work(3,'送信中'), cleanup(4)], 3, ['done']],
]) {
  test('reopenedRequest: ' + name, () => {
    const state = {requestsTrusted:trusted, requests:[...rows].reverse()};
    const value = states.map(state => ({request:4,state}));
    assert.equal(requests.reopenedRequest(state, {value, errors}), expected);
  });
}

const ledgerUpdatedAt = '2026-11-27T07:00:00Z';
for (const [name, time, state, late, overrides] of [
  ['2分後の人待ち', '07:02:00', 'need-user', true],
  ['ちょうど1分後', '07:01:00', 'working', true],
  ['2分後の完了', '07:02:00', 'done', false],
  ['同じ分の外部待ち', '07:00:30', 'need-external', false],
  ['更新前の外部待ち', '06:59:00', 'need-external', false],
  ['更新時刻が不明', '07:02:00', 'need-user', false, {ledgerUpdatedAt:null}],
  ['ほかの行が読めなくても、読めた報告は使う', '07:02:00', 'need-user', true, {reportsReadable:false}],
  ['報告なし', '07:02:00', 'need-user', false, {latestReport:null}],
]) {
  test('lateReport: ' + name, () => {
    const latestReport = {request:2, state, at:`2026-11-27T${time}Z`};
    assert.equal(requests.lateReport({latestReport, ledgerUpdatedAt, reportsReadable:true, ...overrides}), late ? latestReport : null);
  });
}
