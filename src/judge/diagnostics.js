import { parseAnsweredAsks } from '../parse/ask.js';

// 読み取った本文・パスは診断に写さず、解析器の固定文言だけを使う。
const stateMessages = new Map([
  ['依頼番号か送達を解釈できません', '番号か送達を解釈できません'],
  ['表の行を解釈できません', '表ではない行があります'],
  ...['workspace を解釈できません', '主担当を解釈できません', '依頼の表がありません',
    '表の見出し直後の区切り行が不正です', '列の数が見出しと違います',
    '表の必須見出しがありません、または重複しています'].map(message => [message, message]),
]);
export function taskDiagnostics({state, reports, brief}) {
  const format = (file, error, message) => `${file} ${Number.isSafeInteger(error.line) && error.line > 0 ? error.line : 1} 行目: ${message}`;
  const diagnostics = [
    ...state.errors.toSorted((a,b)=>a.line-b.line).map(e=>format('state.md', e, stateMessages.get(e.message) ?? '依頼の表を解釈できません')),
    ...reports.errors.map(e=>format('report.log', e, '報告を解釈できません')),
    ...parseAnsweredAsks(brief?.kind === 'text' ? brief.text : '').errors.map(e=>format('brief.md', e, '答えの番号を読めません')),
  ];
  return diagnostics.length > 5 ? [...diagnostics.slice(0,5), `ほか ${diagnostics.length - 5} 件`] : diagnostics;
}
