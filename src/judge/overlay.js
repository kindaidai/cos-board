import { CHECK, COLUMN, DELIVERY, REPORT, STATE } from '../contract.js';

import { latestRequestReport, referencedAsks } from './current-request.js';
export { currentRequest } from './current-request.js';

function applyOverlay(original, {state, reports, asks, currentRequest, now}) {
  const pending = asks.filter(a => !a.answered && !a.stale);
  const report = latestRequestReport(state, reports, currentRequest);
  const references = referencedAsks(report);
  const live = report?.state === REPORT.USER && (!references.length ||
    references.some(n => !asks.some(a => a.number === n && a.answered)));
  if ([COLUMN.WORKING, COLUMN.EXTERNAL, COLUMN.RESIDENT].includes(original.column) && pending.length) {
    return {...original, state:STATE.USER, column:COLUMN.USER, basis:'ask', rule:'11',
      reason:`未回答の問いがある（${pending.map(a=>'ask/'+a.number).join('、')}）。もとの判定: 規則 ${original.rule}（${original.reason}）`};
  }
  if (original.rule === '9' && live) {
    return {...original, state:STATE.USER, column:COLUMN.USER, basis:'report', rule:'12',
      reason:`作業している pane があるが、依頼 ${currentRequest} の最新の報告が need-user。もとの判定: 規則 9（${original.reason}）`};
  }
  if (original.rule === '10b' && !pending.length && !live) {
    const unsent = state.requests.some(r => [DELIVERY.UNSENT, DELIVERY.SENDING].includes(r.delivery));
    return {...original, state:STATE.WORKING, column:COLUMN.WORKING, basis:'ask', rule:'13',
      badges:unsent ? [...new Set([...original.badges, '未送信の依頼あり'])] : original.badges,
      reason:'need-user の報告が指す問いは答え済み、または次の依頼を送信中。もとの判定: 規則 10b'};
  }
  if (original.rule === '10f' && report?.state === REPORT.WORKING) {
    const elapsed = Number(now) - Date.parse(report.at);
    return {...original, state:STATE.WORKING, column:COLUMN.WORKING, basis:'report', rule:'14',
      reason:`pane は止まっているが、依頼 ${currentRequest} の最新の報告は working（裏の処理を待っている可能性）`,
      needsCheck:now != null && Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= CHECK.stalledMs ? null : original.needsCheck};
  }
  return original;
}


export function overlay(original, context) {
  const result=applyOverlay(original,context),asks=context.asks;
  const badges=[...result.badges];
  if(asks.some(a=>a.state==='answered'))badges.push('答えを配達中');
  if(asks.some(a=>a.state==='acked'))badges.push('答えを適用中');
  let needsCheck=result.needsCheck;
  if(!needsCheck){
    const error=asks.find(a=>a.state==='error');
    const late=asks.find(a=>a.state==='answered'&&Number(context.now)-Date.parse(a.answer?.at)>=60000);
    const rewritten=asks.find(a=>a.rewritten&&!['applied','withdrawn'].includes(a.state));
    if(error)needsCheck=`問いの記録を読めない（ask/${error.number}: ${error.error}）`;
    else if(late)needsCheck=`答えが届いていない可能性（ask/${late.number}）`;
    else if(rewritten)needsCheck=`公開後に問いが書き換えられた（ask/${rewritten.number}）`;
  }
  return {...result,badges:[...new Set(badges)],needsCheck};
}
