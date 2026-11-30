import { DELIVERY, REPORT } from '../contract.js';

// 規則10b〜10gの現在値とは別に、送信中も含めて扱う。
export function currentRequest(state) {
  if (!state?.requestsTrusted) return null;
  return state.requests.filter(r => [DELIVERY.SENDING, DELIVERY.SENT, DELIVERY.RECEIVED].includes(r.delivery))
    .reduce((max, r) => Math.max(max ?? 0, r.number), null);
}
export function latestRequestReport(state, reports, current) {
  return state?.requestsTrusted && !reports.errors.length && current != null
    ? reports.value.findLast(r => r.request === current && r.state !== REPORT.NOTE) ?? null : null;
}
export function referencedAsks(report) {
  return [...(report?.text ?? '').matchAll(/ask\/(\d+)(?:\.md)?/g)].map(m => Number(m[1]));
}
