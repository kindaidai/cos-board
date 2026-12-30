export function slackLink(value){
  if(typeof value!=='string'||[...value].length>500||/[\s\u0000-\u001f\u007f-\u009f]/u.test(value))return null;
  const match=/^https:\/\/((?:[a-z0-9-]+\.)+slack\.com)\//.exec(value);if(!match)return null;
  try{const url=new URL(value);return url.hostname===match[1]&&!url.username&&!url.password&&!url.port?value:null;}catch{return null;}
}
const jst=value=>new Date(+new Date(value)+9*3600000);
export const day=value=>jst(value).toISOString().slice(0,10);
export function time(value,now){const d=jst(value),hm=`${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;return day(value)===day(now)?hm:`${d.getUTCMonth()+1}/${d.getUTCDate()} ${hm}`;}
export const slackKey=(feed,{now,canWrite})=>JSON.stringify([feed,canWrite,day(now)]);
export function slackView(feed,{now,canWrite,via='local',taskId=null,stages=new Map()}){
  if(!feed)return null;if(!feed.ok)return {error:`Slack の記録を読めません: ${feed.reason}`};
  const writable=canWrite&&feed.canMark;
  const blocked=feed.markBlocked==='state-dir'?'状態ディレクトリを使えないため、「見た」は押せません。押してあった件も未対応として出ています':feed.markBlocked==='answers-off'?'回答を無効にして起動しているため、「見た」は押せません':!canWrite?(via==='remote'?'閲覧モードのため、「見た」は押せません':'「見た」を押すには「あなたの番」の「開き直す」を押してください'):null;
  const rows=feed.items.map(item=>{
    const to={me:'あなた宛て',group:`${item.group} 宛て`,'me-and-group':`あなたと ${item.group} 宛て`,thread:'スレッドの返信（メンション無し）'}[item.to];
    const posted=item.postedUntil?`${time(item.postedAt,now)}〜${time(item.postedUntil,now)} · ${item.count} 件`:time(item.postedAt,now);
    const status=[item.replied?'返信済み':null,item.reacted?'リアクション済み':null,item.seen?'見た':null].filter(Boolean).join(' · ')||'返信・リアクションなし';
    const others=item.related?.filter(task=>task.id!==taskId)??[];
    const related=taskId?(others.length?`ほかの関係: ${others.map(task=>task.id).join(' · ')}`:null):item.related===null?null:item.related.length?`関係: ${item.related.map(r=>r.id+(r.title?' '+r.title:'')).join(' · ')}`:'関係: なし';
    return {id:item.id,...(stages.has(item.id)?{stage:stages.get(item.id)}:{}),handled:item.handled,reference:item.reference,reason:item.needsReason===null?null:`判定: ${item.needsReason}`,unknown:item.needs==='unknown'?'宛先を判定できません':null,to,time:posted,meta:[item.from,item.channel,item.thread,posted].filter(Boolean).join(' · '),body:[item.assessment,item.summary].filter(Boolean).join(' · '),related,status,url:slackLink(item.url),action:!writable?null:!item.handled?{label:'見た',seen:true}:item.seen&&!item.replied&&!item.reacted?{label:'未対応に戻す',seen:false}:null};
  });
  const pending=rows.filter(r=>!r.handled&&!r.reference),reference=rows.filter(r=>r.reference),done=rows.filter(r=>r.handled);
  return {heading:`Slack から届いたもの 未対応 ${pending.length} 件`,pending,reference,referenceLabel:`参考 ${reference.length} 件`,done,doneLabel:`済み ${done.length} 件`,blocked,empty:pending.length?null:'未対応はありません',problem:feed.problemCount?`読めない行 ${feed.problemCount} 件`:null,problems:feed.problems,omitted:feed.omitted?`ほか ${feed.omitted} 件は表示していません`:null};
}
