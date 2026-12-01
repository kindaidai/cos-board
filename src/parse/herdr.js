import { STATUS, VALID_WORKSPACE } from '../contract.js';

// Herdr の Claude Code 連携は会話の ID を {kind:'id', value:'<ID>'} で返す。ほかの形は会話の ID として扱わない。
function agentSession(value) {
  if (typeof value === 'string') return value.trim() ? value : null;
  return value?.kind === 'id' && typeof value.value === 'string' && value.value.trim() ? value.value : null;
}

export function parseHerdr(text, kind) {
  const fail = message => ({value: [],warnings:[],dropped:0,errors: [{line: 1, message: message.replace(/[\r\n]+/g, ' ')}]});
  let json;
  try { json = JSON.parse(text); } catch { return fail('Herdr の出力が JSON ではありません'); }
  if (json?.error) return fail(`Herdr: ${json.error.message ?? json.error.code ?? 'エラー'}`);
  const rows = json?.result?.[kind];
  if (!Array.isArray(rows)) return fail(`Herdr の ${kind} 配列がありません`);
  const value = [],warnings=[];let dropped=0;
  for (const row of rows) {
    if (!row || typeof row.workspace_id !== 'string' || !VALID_WORKSPACE.test(row.workspace_id)) {warnings.push('workspace_id が不正です');dropped++;continue;}
    if (kind === 'workspaces') {
      const number=Number.isSafeInteger(row.number)&&row.number>=0?row.number:null,label=typeof row.label==='string'?row.label:'';
      if(number===null||typeof row.label!=='string')warnings.push('workspace の番号またはラベルが不正です');
      value.push({...row,number,label});
    } else {
      if (typeof row.pane_id !== 'string' || !row.pane_id || typeof row.agent !== 'string') {warnings.push('agent の pane_id または agent が不正です');dropped++;continue;}
      value.push({...row, name: typeof row.name === 'string' ? row.name : null, agent_session: agentSession(row.agent_session),
        agent_status: Object.values(STATUS).includes(row.agent_status) ? row.agent_status : STATUS.UNKNOWN,
        cwd: typeof row.cwd === 'string' ? row.cwd : '', terminal_title_stripped: typeof row.terminal_title_stripped === 'string' ? row.terminal_title_stripped : ''});
    }
  }
  return {value, errors: [],warnings,dropped};
}
