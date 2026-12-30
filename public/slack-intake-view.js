import {day,time,slackLink} from './slack-view.js';

const warningMs=5*60000;
const labels={received:'受けた',woken:'CoS に渡した',unrecorded:'CoS が確認済み・処理の記録なし',routed:'回した',ask:'札','no-reply':'返事不要',seen:'見た',replied:'返信済み'};
const askLabels={waiting:'回答待ち',answered:'回答済み',withdrawn:'取り下げ',missing:'札が無いか読めません'};

export function stageText({stage,ask,reason}){
 if(stage==='ask')return '札 '+ask.number+'（'+askLabels[ask.state]+'）';
 if(stage==='no-reply')return '返事不要（'+reason+'）';
 return labels[stage];
}
function routeText({task,title,request,current,report,archived},now){
 const parts=['→ '+task+(title?' '+title:'')];
 if(request!==null)parts.push('依頼 '+request);
 if(archived)parts.push('片付け済み');
 else{
  parts.push(report?report.state+' '+time(report.at,now)+'「'+report.text+'」':'報告はまだありません');
  if(request!==null&&current!==null&&request!==current)parts.push('いまは依頼 '+current);
 }
 return parts.join(' · ');
}
export function intakeWarning(oldest,now){
 const age=now-Date.parse(oldest);
 return age>warningMs?'いちばん古い件 '+Math.floor(age/60000)+' 分':null;
}
export const slackIntakeKey=(intake,{now})=>JSON.stringify([intake,day(now)]);
export function slackIntakeView(intake,{now}){
 if(!intake)return null;
 if(!intake.ok)return {error:'Slack の受け取りを表示できません（'+intake.reason+'）'};
 const {counts,pending,latest,items,omitted,partial,oldestPendingAt}=intake;
 const totals=['未処理 '+pending];
 for(const stage of ['routed','ask','no-reply','seen','replied'])if(counts[stage])totals.push(labels[stage]+' '+counts[stage]);
 const meta=item=>[time(item.postedUntil??item.postedAt,now),item.from,item.channel,item.count>1?item.count+' 件':null].filter(Boolean).join(' · ');
 return {
  heading:'Slack 本人宛て（24 時間）: '+totals.join(' · '),
  latest:latest?meta(latest)+' · '+labels[latest.stage]:null,
  warning:intakeWarning(oldestPendingAt,now),
  partial:partial?'片付け済みのタスクの一部を読めません':null,
  omitted:omitted?'ほか '+omitted+' 件は表示していません':null,
  rows:items.map(item=>({id:item.id,meta:meta(item),summary:item.summary,stage:stageText(item),
   routes:item.routes.map(route=>routeText(route,now)),url:slackLink(item.url)})),
 };
}
