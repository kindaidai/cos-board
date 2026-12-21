import { leadAgent } from './lead-agent.js';
import { overlay } from './overlay.js';
import { currentRequest } from './current-request.js';
import { CLEANUP_REQUEST_PREFIX, STATE, STATE_COLUMN, STATUS, REPORT, DELIVERY, PHASE, COLUMN } from '../contract.js';

function decision(row, rule, reason, {state, basis = 'ledger', needsCheck = null, badges = [], column} = {}) {
  const ledgerState = Object.values(STATE).includes(row.ledgerStateRaw) ? row.ledgerStateRaw : null;
  const selected = state === undefined ? ledgerState : state;
  return {state: selected, column: column ?? STATE_COLUMN[selected] ?? COLUMN.WORKING, rule, reason, basis,
    needsCheck: needsCheck ?? (row.nextAction.startsWith('要確認:') ? row.nextAction.slice(4).trim() : null) ??
      (ledgerState === null ? '台帳の状態を解釈できない' : null), badges};
}

export function judgePanes({row, state, reports, panes, agentsPartial=false}) {
  const stay = (rule, reason, options = {}) => decision(row, rule, reason, options);
  if(agentsPartial&&!panes.some(p=>[STATUS.BLOCKED,STATUS.WORKING].includes(p.agent_status)))return stay('7','状態が読めない pane がある',{needsCheck:'Herdr の agent の一覧に読めない行があります'});
  if (!panes.length) return stay('10', 'pane が見つからない', {needsCheck: 'pane が見つからない'});
  if (!agentsPartial && panes.some(p => p.agent_status === STATUS.UNKNOWN || !Object.values(STATUS).includes(p.agent_status))) return stay('7', '状態が読めない pane がある', {needsCheck: '状態が読めない pane がある'});
  if (panes.some(p => p.agent_status === STATUS.BLOCKED)) return stay('8', '許可や入力を待っている pane がある', {state: STATE.USER, basis: 'herdr'});
  if (panes.some(p => p.agent_status === STATUS.WORKING)) return stay('9', '作業している pane がある', {state: STATE.WORKING, basis: 'herdr'});
  if (!state.requestsTrusted || reports.errors.length) return stay('10a', '依頼の表または報告を解釈できない', {needsCheck: '依頼の表または報告を解釈できない'});
  const current = state.requests.filter(r => [DELIVERY.SENT, DELIVERY.RECEIVED].includes(r.delivery)).reduce((max, r) => Math.max(max, r.number), 0);
  const report = reports.value.findLast(r => r.request === current && r.state !== REPORT.NOTE);
  const cleanup = state.requests.find(r => r.number === current)?.summary?.startsWith(CLEANUP_REQUEST_PREFIX);
  const watching = reason => stay('10i', reason, {state: STATE.EXTERNAL, column: COLUMN.RESIDENT, basis: 'report'});
  if (report?.state === REPORT.USER) return stay('10b', '現在の依頼の報告が need-user', {state: STATE.USER, basis: 'report'});
  if (report?.state === REPORT.EXTERNAL && state.resident && !cleanup && state.phase !== PHASE.CANCEL) {
    return watching('常駐のタスクが見張りに戻っている（現在の依頼の報告が need-external）');
  }
  if (report?.state === REPORT.EXTERNAL) return stay('10c', '現在の依頼の報告が need-external', {state: STATE.EXTERNAL, basis: 'report'});
  if (report?.state === REPORT.DONE) {
    if (state.requests.some(r => [DELIVERY.UNSENT, DELIVERY.SENDING].includes(r.delivery))) return stay('10e', '完了報告はあるが未送信の依頼がある', {badges: ['未送信の依頼あり']});
    if (cleanup) return stay('10d', '閉じる前の片付けの依頼が完了し、未送信の依頼もない', {state: STATE.DONE, basis: 'report'});
    if (state.phase === PHASE.CANCEL) return stay('10h', '中止の依頼が完了。片付けは送らず workspace が閉じられるのを待つ', {needsCheck: '中止予定: workspace が閉じられるのを待つ', badges: ['中止']});
    if (state.resident) return watching('常駐のタスクが作業の依頼を完了。片付けは送らず見張りに戻っている');
    return stay('10g', '作業の依頼が完了。CoS が閉じる前の片付けを送るまで作業中', {state: STATE.WORKING, basis: 'report'});
  }
  const reason = `全部の pane が止まっているが、${current ? `依頼 ${current} の報告が working のまま（または無い）` : '現在の依頼が無い'}`;
  return stay('10f', reason, {needsCheck: reason});
}

export function judgeTask({row, state, reports, lead, leadHerdr = null, herdr, asks = [], now}) {
  const stay = (rule, reason, options) => decision(row, rule, reason, options);
  const aligned = Boolean(state?.structureTrusted && row.workspace === state.workspace && Boolean(row.closed) === Boolean(state.closed));
  const present = herdr.ok && Boolean(row.workspace) && herdr.workspaces.some(w => w.workspace_id === row.workspace);
  const canFocus = Boolean(aligned && present && row.workspace);
  let result;
  if (!herdr.ok) result = stay('0', 'Herdr を取得できないため台帳の状態を表示');
  else if (row.ledgerStateRaw === STATE.DRAFT) result = stay('1', '起動途中の下書き', {badges: state?.phase ? [state.phase] : []});
  else if (!state?.structureTrusted) result = stay('2', 'state.md が読めない', {needsCheck: 'state.md が読めない'});
  else if (!aligned) result = stay('3', 'workspace の記録が食い違う', {needsCheck: 'workspace の記録が食い違う'});
  else if ((row.ledgerStateRaw === STATE.DONE || state.phase === PHASE.CANCEL) && !present) result = stay('4', 'workspace が無く片付け待ち', {column: COLUMN.DONE, badges: state.phase === PHASE.CANCEL ? ['片付け待ち', '中止'] : ['片付け待ち']});
  else if (row.ledgerStateRaw === STATE.DONE) result = stay('5', '台帳で完了しており workspace が残っている');
  else if (row.closed && state.resident) {
    const unsent = state.requests.some(r => [DELIVERY.UNSENT, DELIVERY.SENDING].includes(r.delivery));
    const unreadable = !state.requestsTrusted || reports.errors.length;
    result = stay('5b', '常駐のタスクが workspace を閉じて眠っている（見張りは外で動いている）', {
      state: STATE.EXTERNAL, column: COLUMN.RESIDENT, badges: unsent ? ['未送信の依頼あり'] : [],
      needsCheck: unreadable ? '依頼の表または報告を解釈できない' :
        unsent ? '閉じて眠っている常駐に未送信の依頼がある（起こして送る）' : null,
    });
  }
  else if (!present) result = stay('5a', '作業の途中で workspace が閉じられた', {needsCheck: 'workspace が閉じられた（片付け済みにするか迷子として立て直すかを CoS が聞く）'});
  else if(herdr.agentsPartial)result=judgePanes({row,state,reports,panes:herdr.agents.filter(a=>a.workspace_id===row.workspace),agentsPartial:true});
  else if (typeof lead !== 'string' || !lead.trim()) result = stay('6', 'lead が読めない', {needsCheck: 'lead が読めない'});
  else {
    const isLead = leadAgent({row,state,lead,leadHerdr,herdr});
    if (!isLead) result = stay('6', '記録に一致する主担当が居ない', {state: STATE.LOST, basis: 'herdr'});
    else result = judgePanes({row, state, reports, panes: herdr.agents.filter(a => a.workspace_id === row.workspace)});
  }
  if (reports.errors.length) result.badges.push('報告に読めない行あり');
  if (state?.requestWarnings > 0) result.badges.push('依頼の表に読めない行あり');
  const final = overlay({...result, canFocus}, {state, reports, asks, currentRequest: currentRequest(state), now});
  if (state?.resident && final.column !== COLUMN.RESIDENT && !final.badges.includes('常駐')) final.badges.push('常駐');
  return final;
}
