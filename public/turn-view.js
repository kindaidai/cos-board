export const COS_TASK_ID = 'cos';
const labels={ask:'質問に答える',permission:'許可の確認',merge:'PR をマージ',manual:'手作業'};
const format=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});

export function waited(since, nowMs) {
  if (!since || !Number.isFinite(Date.parse(since))) return '時刻不明';
  const minutes=Math.max(0,Math.floor((nowMs-Date.parse(since))/60000));
  if (minutes<1) return '1 分以内';
  if (minutes<60) return minutes+' 分';
  if (minutes<1440) return Math.floor(minutes/60)+' 時間 '+minutes%60+' 分';
  return Math.floor(minutes/1440)+' 日';
}
export function turnView(turn, nowMs) {
  const place=turn.workspace ? '場所 '+(turn.workspace.number ?? turn.workspace.id) : '場所不明';
  const observed=turn.sinceSource==='observed';
  return {kindLabel:labels[turn.kind],summary:withLabel(turn.summary,turn.label),
    location:place+(turn.direct ? ' · この pane で直接答える' : ''),
    since:turn.since ? format.format(new Date(turn.since)) : '時刻不明',
    waited:observed && turn.since ? Math.max(0,Math.floor((nowMs-Date.parse(turn.since))/60000))+' 分以上（ボードが気づいてから）' : waited(turn.since,nowMs),
    detailLabel:turn.kind==='permission' ? '画面' : turn.askFile ? '全文' : null,
    focusTarget:turn.canFocus && turn.workspace ? {workspaceId:turn.workspace.id,...(turn.paneId ? {paneId:turn.paneId} : {})} : null};
}
// 詳細・回答フォーム・更新時の検査で同じ問いを引く。
export function findAsk(board, {taskId,askFile}) {
  const card=taskId===COS_TASK_ID?board.cosAsks:[...board.drafts,...board.columns.flatMap(c=>c.cards)].find(c=>c.id===taskId);
  return {card,ask:card?.asks?.find(a=>a.file===askFile)};
}
export function detailContent(board, turn) {
  const cards=[...board.drafts,...board.columns.flatMap(c=>c.cards)];
  if (turn.kind==='permission') {
    const pane=cards.flatMap(c=>c.panes).find(p=>p.paneId===turn.paneId);
    return {title:'許可の確認',subtitle:turn.title+' · '+turn.paneId,
      body:pane?.prompt?.ok ? pane.prompt.text : '画面を読めません（'+(pane?.prompt?.reason ?? '見つかりません')+'）'};
  }
  const {ask}=findAsk(board,turn);
  return {title:ask?.title ?? '問い',subtitle:turn.taskId===COS_TASK_ID?'CoS の確認 · '+COS_TASK_ID+'-'+Number.parseInt(turn.askFile):turn.taskId+' · ask/'+turn.askFile,
    body:ask?.body ?? ask?.error ?? '問いが見つかりません'};
}

export function questionView({question, options}) {
  return {question,options:options.map(text=>({text,recommended:text.includes('推奨')}))};
}

const withLabel = (text, label) => label ? `【${label}】${text}` : text;
export function askHeading(ask, label) {
  return withLabel(`ask/${ask.number} ${ask.title}`, label);
}

export function askDetailTarget(card, ask) {
  const place=card.workspace?.id.replace(/^w/,'');
  return {key:`ask:${card.id}:${ask.file}`,kind:'ask',taskId:card.id,askFile:ask.file,
    label:place ? `${place}-${ask.number}` : null};
}
export function staleAskNotice(ask, currentRequest) {
  return ask.stale ? `古い問いの可能性（依頼 ${ask.request}。いまは依頼 ${currentRequest}）` : '';
}

export function deadlineView(deadline,nowMs) {
  if(!deadline||!Number.isFinite(Date.parse(deadline)))return null;
  const remaining=Date.parse(deadline)-nowMs;
  return {text:`期限 ${format.format(new Date(deadline))}${remaining<=0?'（期限切れ）':`（あと ${Math.ceil(remaining/60000)} 分）`}`,
    className:remaining<=0?'overdue':remaining<3600000?'due-soon':''};
}
export function answerSummary(ask) {
  if(!ask.answer)return `ask/${ask.number}`;
  const by={board:'ボード',cos:'CoS',pane:'主担当',lead:'主担当'}[ask.answer.by];
  const status={answered:'配達中',acked:'適用中',applied:'適用済み',withdrawn:'取り下げ'}[ask.state];
  return `ask/${ask.number}: ${by}・${ask.answer.choiceText||[...ask.answer.note].slice(0,60).join('')}・${status}`;
}
