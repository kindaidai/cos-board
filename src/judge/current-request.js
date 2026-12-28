import { CLEANUP_REQUEST_PREFIX, DELIVERY, REPORT } from '../contract.js';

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

const isCleanup = request => request.summary?.startsWith(CLEANUP_REQUEST_PREFIX);

export function reopenedRequest(state, reports) {
  if (!state?.requestsTrusted) return null;
  const live = state.requests
    .filter(r => [DELIVERY.UNSENT, DELIVERY.SENDING, DELIVERY.SENT, DELIVERY.RECEIVED].includes(r.delivery))
    .sort((a, b) => a.number - b.number);
  const first = live.find(isCleanup);
  if (!first) return null;
  const tail = live.filter(r => r.number > first.number);
  if (!tail.some(r => !isCleanup(r))) return null;

  const unsent = tail.find(r => !isCleanup(r) && [DELIVERY.UNSENT, DELIVERY.SENDING].includes(r.delivery));
  if (unsent) return unsent.number;
  const last = tail.at(-1);
  if (isCleanup(last) && [DELIVERY.SENT, DELIVERY.RECEIVED].includes(last.delivery)
      && latestRequestReport(state, reports, last.number)?.state === REPORT.DONE) return null;
  return last.number;
}

// 読めない行がほかにあっても、読めた報告だけで再開と分かる。
export function lateReport({latestReport, ledgerUpdatedAt}) {
  if (!latestReport || latestReport.state === REPORT.DONE || ledgerUpdatedAt == null) return null;
  // 台帳の時刻は分単位なので、同じ分の報告は除く。
  return Date.parse(latestReport.at) >= Date.parse(ledgerUpdatedAt) + 60000 ? latestReport : null;
}

export function referencedAsks(report) {
  return [...(report?.text ?? '').matchAll(/ask\/(\d+)(?:\.md)?/g)].map(m => Number(m[1]));
}

/** @param {import('../contract.js').UserReportContext} context
 * @returns {import('../contract.js').Report|null}
 */
export function liveUserReport({draft=false,done=false,latestReport,currentRequest}){
 return !draft&&!done&&latestReport?.state===REPORT.USER&&!(currentRequest!=null&&latestReport.request<currentRequest)?latestReport:null;
}
