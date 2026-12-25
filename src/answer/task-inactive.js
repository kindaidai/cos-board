import {STATE,PHASE} from '../contract.js';
// 台帳の行は CoS が書くまで「下書き」のまま残る。主担当の起動が state.md に記録されていれば、問いは生きているとみなす。
// 主担当の pane と会話の照合は、呼び出し側がこのあと必ず行う。
const STARTED_PHASES=[PHASE.STARTED,PHASE.RUNNING];
export function taskInactive(row,state) {
  if(!state?.structureTrusted||state.phase===PHASE.CANCEL||row.ledgerStateRaw===STATE.DONE)return true;
  return row.ledgerStateRaw===STATE.DRAFT&&!STARTED_PHASES.includes(state.phase);
}
