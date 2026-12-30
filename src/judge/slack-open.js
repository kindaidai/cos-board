import {requestSections} from '../parse/brief.js';
import {COS_TASK_ID,SLACK_WATCH_TASK_ID} from '../contract.js';
import {slackRefIds} from '../parse/slack-ref.js';

export function routedSlackIds({id,draft,cancel,briefText,stateText,reportText}){
 if(draft||cancel||id===COS_TASK_ID)return [];
 return (id===SLACK_WATCH_TASK_ID?[briefText]:[briefText,stateText,reportText]).flatMap(slackRefIds);
}

export function slackRoutes(task){
 const routes=new Map(routedSlackIds(task).map(slackId=>[slackId,{slackId,request:null,at:null}]));
 if(!routes.size)return [];
 let section=null,fence=null;
 for(const line of (task.briefText??'').split(/\r?\n/)){
  const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if(fence){
   if(marker?.[1].startsWith(fence)&&!marker[2].trim())fence=null;
  }else if(marker)fence=marker[1];
  else if(/^ {0,3}#{1,2}(?:[ \t]|$)/.test(line))section=requestSections(line)[0]??null;
  // 見出し自体の URL も同じ節の依頼として扱う。
  if(!section)continue;
  for(const id of slackRefIds(line)){
   const route=routes.get(id);
   if(route&&(route.request===null||section.number<route.request)){
    route.request=section.number;route.at=section.at;
   }
  }
 }
 return [...routes.values()];
}

export const slackChoices=[/^担当を立てる(?=$|[（(:：\s])/,/^自分で返す(?=$|[（(:：\s])/,/^返さない(?=$|[（(:：\s])/];
const [,self,skip]=slackChoices;
const none=Object.freeze({message:null,quiet:false}),quiet=Object.freeze({message:null,quiet:true});

/** @returns {{message:string|null,quiet:boolean}} */
export function judgeSlackOpen({item,now,limits,triage,routed,cosByNumber,brokenAsks}){
 const {id,url,needs,replied,reacted,postedAt,lastAt}=item,mark=triage.marks.get(id);
 const row=text=>routed.has(id)?none:({message:text+' '+url,quiet:false});
 if(replied||reacted)return none;
 if(mark?.kind==='no-reply'||mark?.kind==='replied')return quiet;
 const age=now-lastAt;
 if(!mark){
  if(!['me','group'].includes(needs)||postedAt<Date.parse(triage.since)||age<=limits.slackOpenMs||age>limits.slackOpenMaxAgeMs)return none;
  return row(`投稿から ${Math.floor(age/60000)} 分、担当にも札にも「返事不要」の記録にもありません`);
 }
 const record=cosByNumber.get(mark.ask),label='cos/ask/'+mark.ask;
 if(!record||record.error||record.ambiguous||record.open?.openId!==mark.openId||(!record.answer&&brokenAsks.has(mark.ask)))
  return row(`札 ${label} が無いか、読めないか、登録したときの札と違います`);
 const {answer}=record;
 if(!answer)return quiet;
 if(answer.withdrawn)return row(`札 ${label} は取り下げられ、次の札も記録もありません`);
 if(skip.test(answer.choiceText))return quiet;
 const elapsed=now-Date.parse(answer.at),count=unit=>Number.isFinite(elapsed)?Math.floor(elapsed/unit):'不明';
 if(self.test(answer.choiceText)){
  if(elapsed<=limits.slackOpenSelfMs)return quiet;
  return row(`「自分で返す」（${label}）から ${count(3600000)} 時間、返信の記録がありません。Slack を読み、返信済みなら replied を記録し、まだなら札を出し直してください`);
 }
 if(elapsed<=limits.slackOpenMs||age>limits.slackOpenMaxAgeMs)return none;
 return row(`札 ${label} の答えから ${count(60000)} 分、担当の依頼書にありません`);
}
