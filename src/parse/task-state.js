import { DELIVERY, VALID_WORKSPACE, VALID_PANE } from '../contract.js';
import { readTable } from './table.js';

const canceledDelivery = /^取り消し(?:（(.*)）)?$/;
const validDelivery = value => Object.values(DELIVERY).includes(value) || canceledDelivery.test(value);

export function parseTaskState(text) {
  const errors = [];
  const workspaceText = /^- workspace:\s*(.+)$/m.exec(text)?.[1]?.trim();
  const closed = workspaceText === '（閉じた）';
  const workspace = closed || workspaceText === '（未作成）' ? '' : /^([A-Za-z0-9]+)(?:（|\s|$)/.exec(workspaceText ?? '')?.[1];
  const leadText = /^- 主担当:\s*(.+)$/m.exec(text)?.[1];
  const leadMatch = /^名前 (\S+) \/ pane (\S+)(?: \/ agent (\S+))? \/ セッションは lead\s*$/.exec(leadText ?? '');
  if (workspace === undefined || (workspace && !VALID_WORKSPACE.test(workspace))) errors.push({scope: 'structure', line: 1, message: 'workspace を解釈できません'});
  const pane = leadMatch?.[2] === '（未起動）' ? '' : leadMatch?.[2];
  if (!leadMatch || (pane && !VALID_PANE.test(pane))) errors.push({scope: 'structure', line: 1, message: '主担当を解釈できません'});
  const table = readTable(text, '依頼', ['番号', '送達'], {
    allowInterleavedText:true,
    includeOutsideRow: fields => /^[1-9]\d*$/.test(fields['番号']) && validDelivery(fields['送達']),
  });
  errors.push(...table.errors.map(e => ({...e, scope: 'requests'})),
    ...table.warnings.map(e => ({...e, scope:'request-warning'})));
  const requests = [];
  const summaryHeader = table.headers?.find(h => h.startsWith('中身'));
  const validNumber = raw => /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw));
  const counts = new Map();
  for (const {fields} of table.rows) {
    if (validNumber(fields['番号'])) {
      const number = Number(fields['番号']);
      counts.set(number, (counts.get(number) ?? 0) + 1);
    }
  }
  const latestDelivered = table.rows.reduce((max, {fields}) =>
    validNumber(fields['番号']) && [DELIVERY.SENT, DELIVERY.RECEIVED].includes(fields['送達'])
      ? Math.max(max, Number(fields['番号'])) : max, 0);
  let requestWarnings = table.warnings.length;
  for (const {fields, line} of table.rows) {
    const number = Number(fields['番号']);
    const canceled = canceledDelivery.exec(fields['送達']);
    const delivery = canceled ? DELIVERY.CANCELED : fields['送達'];
    const uniqueNumber = validNumber(fields['番号']) && counts.get(number) === 1;
    if (!uniqueNumber || !validDelivery(delivery)) {
      const warning = uniqueNumber && number < latestDelivered;
      if (warning) requestWarnings++;
      errors.push({scope: warning ? 'request-warning' : 'requests', line, message: '依頼番号か送達を解釈できません'});
      continue;
    }
    requests.push({number, summary: summaryHeader ? fields[summaryHeader] : '', delivery, reason: canceled?.[1] ?? null});
  }
  return {value: {phase: /^- 段階:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? '', workspace: workspace ?? '',
    closed, resident: /^- 常駐:[ \t　]*はい(?:\s|（|$)/m.test(text),
    lead: leadMatch ? {name: leadMatch[1], pane, agent: leadMatch[3] ?? 'claude'} : null, requests, requestWarnings,
    structureTrusted: !errors.some(e => e.scope === 'structure'), requestsTrusted: !errors.some(e => e.scope === 'requests')}, errors};
}
