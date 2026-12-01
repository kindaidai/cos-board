const headlines={review:'レビュー待ち',settle:'settle 待ち',blocked:'settle 済み・まだマージできない',mergeable:'マージできる',merged:'マージ済み',closed:'閉じた（マージなし）'};
const blockers={draft:'下書き',conflict:'コンフリクトあり','conflict-unknown':'コンフリクトを確認中','ci-failure':'CI が失敗','ci-pending':'CI 実行中','threads-unknown':'スレッドが多く数え切れない'};
const time=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hour12:false});
export function prStageView(stage,{formatTime=value=>time.format(new Date(value))}={}) {
  if(!stage||stage.read==='off'&&!stage.settled)return null;
  const github=stage.github,previous=github&&['error','stale'].includes(stage.read);
  const failure=`GitHub を読めません（${stage.readReason}）`;
  let headline=headlines[stage.stage]??(stage.read==='error'?failure:stage.read==='off'?'settle 済み':'GitHub を読んでいます…');
  if(previous)headline=`前回（${formatTime(stage.checkedAt)}）: ${headline}`;
  const tone=previous?'muted':stage.stage==='mergeable'?'accent':stage.stage==='blocked'?'warn':'muted';
  const robot={reviewed:'済み',none:'未',unknown:'未確認'},pilot={reviewed:'済み',requested:'依頼中',none:'なし',unknown:'未確認'};
  const steps=[
    {text:'CodeRabbit '+(robot[github?.coderabbit]??'未確認'),done:github?.coderabbit==='reviewed'},
    {text:'Copilot '+(pilot[github?.copilot]??'未確認'),done:github?.copilot==='reviewed'},
    {text:'settle '+(stage.settled?'済み':['review','settle'].includes(stage.stage)?'未':'印なし'),done:stage.settled},
    {text:'マージできる',done:stage.stage==='mergeable'},
    {text:'マージ済み',done:stage.stage==='merged'},
  ];
  const notes=(stage.blockers??[]).map(b=>b==='bot-threads'?`未解決の指摘 ${github?.botThreads??0} 件`:blockers[b]).filter(Boolean);
  if(stage.settled&&github?.copilot==='requested')notes.push('Copilot 依頼中');
  if(github?.humanThreads)notes.push(`人のスレッド ${github.humanThreads} 件（閉じない）`);
  if(github&&stage.read==='error')notes.push(failure);
  return {headline,tone,steps,notes};
}
export function prSummary(prs=[],stages=[]) {
  const urls=new Set(prs.map(p=>p?.url));
  const values=stages.filter(s=>urls.has(s.url)),mergeable=values.filter(s=>s.read==='ok'&&s.stage==='mergeable').length,errors=values.filter(s=>s.read==='error').length;
  return `PR ${prs.length} 件`+(mergeable?` · マージできる ${mergeable}`:'')+(errors?` · 読めない ${errors}`:'');
}
// 問い・許可のモーダルでは PR を畳む。PR 専用のモーダルでは開いたまま見せる。
export function prFold(mode,count){return mode!=='prs'&&count>0;}
export function detailReferences(board,target,opened) {
  const cards=[...(board.drafts??[]),...(board.columns??[]).flatMap(c=>c.cards??[])];
  const value=(target.mode==='prs'||target.mode==='ask'&&target.taskId!=='cos')?cards.find(c=>c.id===target.taskId):(board.turns??[]).find(t=>t.key===target.key);
  return value?{ticket:value.ticket??null,prs:value.prs??[]}:opened;
}
