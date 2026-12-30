export const COS_TASK_ID = 'cos';
const categories={permission:'許可',merge:'マージ',slack:'Slack 返信',email:'Email',decision:'判断',work:'作業'};
function categoryOf({category,kind,form}){
  if(Object.hasOwn(categories,category))return category;
  if(kind==='permission'||kind==='merge')return kind;
  return kind==='manual'||form==='work'?'work':'decision';
}
const turnKey=turn=>JSON.stringify([turn.key,turn.permissionSeq,turn.openId]);

// 選択中は描画が保留される。受信時には消えた札だけを忘れ、見ていない札は加えない。
export function turnFilterReceive(turns,filter){
  if(!filter.category)return filter;
  if(!turns.length)return {category:null,known:new Set()};
  const known=new Set(turns.map(turnKey).filter(key=>filter.known.has(key)));
  return known.size===filter.known.size?filter:{category:filter.category,known};
}

export function turnFilterPress(turns,filter,category){
  if(category===null||category===filter.category)return {category:null,known:new Set()};
  return {category,known:new Set(turns.map(turnKey))};
}

export function turnFilterView(turns,filter){
  const category=turns.length?filter.category:null,known=new Set(),visible=[];
  const byCategory=new Map(Object.entries(categories).map(([key,label])=>[key,{category:key,label,count:0,fresh:0,pressed:key===category}]));
  let hiddenFresh=0;
  for(const turn of turns){
    const button=byCategory.get(categoryOf(turn));
    button.count++;
    if(category===null||button.pressed)visible.push(turn);
    if(category===null)continue;
    const key=turnKey(turn);
    if(button.pressed||filter.known.has(key))known.add(key);
    else{button.fresh++;hiddenFresh++;}
  }
  const all={category:null,label:'すべて',count:turns.length,fresh:0,pressed:category===null};
  return {category,known,buttons:[all,...byCategory.values()],visible,hidden:turns.length-visible.length,hiddenFresh};
}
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
  const category=categoryOf(turn);
  const mark=category==='slack'?/^\s*\[Slack[^\]]*\]\s*/i:category==='email'?/^\s*\[Email[^\]]*\]\s*/i:category==='merge'?/^\s*\[マージ\]\s*/:null;
  const summary=mark?turn.summary?.replace(mark,'')||turn.summary:turn.summary;
  return {category,categoryLabel:categories[category],summary,
    location:place+(turn.direct ? ' · この pane で直接答える' : ''),
    since:turn.since ? format.format(new Date(turn.since)) : '時刻不明',
    waited:observed && turn.since ? Math.max(0,Math.floor((nowMs-Date.parse(turn.since))/60000))+' 分以上（ボードが気づいてから）' : waited(turn.since,nowMs),
    detailLabel:turn.kind==='permission' ? (turn.permission?.readable?'全文を読む':'画面を読む') : turn.askFile ? (turn.form==='work'?'手順':'全文') : null,
    focusTarget:turn.canFocus && turn.workspace ? {workspaceId:turn.workspace.id,...((turn.kind==='ask'?turn.leadPaneId:turn.paneId) ? {paneId:turn.kind==='ask'?turn.leadPaneId:turn.paneId} : {})} : null};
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
    const now=board.turns?.find(t=>t.key===turn.key)??turn;
    return {subject:now.subject??now.title,title:'許可の確認',subtitle:now.title+' · '+turn.paneId,
      body:pane?.prompt?.ok ? pane.prompt.text : '画面を読めません（'+(pane?.prompt?.reason ?? '見つかりません')+'）'};
  }
  const {ask}=findAsk(board,turn);
  const subject=board.turns?.find(t=>t.key===turn.key)?.subject??turn.subject??turn.title;
  return {subject,title:ask?.title ?? '問い',subtitle:turn.taskId===COS_TASK_ID?'CoS の確認 · '+COS_TASK_ID+'-'+Number.parseInt(turn.askFile):turn.taskId+' · ask/'+turn.askFile,
    body:ask?.body ?? ask?.error ?? '問いが見つかりません'};
}

export function questionView({question, options, form}) {
  // 作業の「済んだ・できない」は固定なので、一覧には並べない。
  return {question,options:(form==='work' ? [] : options).map(text=>({text,recommended:text.includes('推奨')}))};
}

export function askDetailTarget(card, ask) {
  return {subject:ask.subject??card.title,key:`ask:${card.id}:${ask.file}`,kind:'ask',taskId:card.id,askFile:ask.file,form:ask.form??'question',needsMac:ask.needsMac??false,paneOnly:ask.paneOnly??false,
    workspace:card.workspace??null,canFocus:card.canFocus??false,leadPaneId:card.panes?.find(p=>p.role==='lead')?.paneId??null,
    label:`${card.id}-${ask.number}`};
}
export function deadlineView(deadline,nowMs) {
  if(!deadline||!Number.isFinite(Date.parse(deadline)))return null;
  const remaining=Date.parse(deadline)-nowMs;
  return {text:`期限 ${format.format(new Date(deadline))}${remaining<=0?'（期限切れ）':`（あと ${Math.ceil(remaining/60000)} 分）`}`,
    className:remaining<=0?'overdue':remaining<3600000?'due-soon':''};
}

export function groupMergeTurns(turns){
  const groups=new Map(),rows=[];
  for(const turn of turns){
    if(turn.paneOnly||!turn.merge?.auto||!turn.merge.urls.length){rows.push(turn);continue;}
    const key=JSON.stringify(turn.merge.urls);
    if(groups.has(key))groups.get(key).others.push(turn);
    else{
      const row={...turn,others:[]};
      groups.set(key,row);
      rows.push(row);
    }
  }
  return rows;
}
