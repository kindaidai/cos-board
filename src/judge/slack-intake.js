import {CHECK,LIMITS,REPORT,SLACK_STAGES} from '../contract.js';
import {reportKey} from '../watch/items.js';
import {slackRoutes} from './slack-open.js';
import {slackReports} from './slack-reports.js';

const lastPost=item=>item.postedUntil??item.postedAt;
const short=text=>text==null?null:[...text].slice(0,200).join('');
const earliest=(a,b)=>b&&(!a||Date.parse(b)<Date.parse(a))?b:a;

function routeIndex(tasks,titles,archive){
 const index=new Map();
 function add(id,at,route){
  if(!index.has(id))index.set(id,{routes:[],at:null});
  const entry=index.get(id);
  if(entry.routes.some(r=>r.task===route.task))return;
  entry.routes.push(route);
  entry.at=earliest(entry.at,at);
 }
 for(const task of tasks.toSorted((a,b)=>a.id.localeCompare(b.id,'en'))){
  const refs=slackRoutes(task);
  if(!refs.length)continue;
  const reports=new Map();
  for(const r of task.reports??[])if(r.state!==REPORT.NOTE){
   reports.set(r.request,r);reports.set(null,r);
  }
  for(const {slackId,request,at} of refs){
   const r=reports.get(request);
   const report=r?{state:r.state,at:r.at,text:short(r.text.replace(/[\p{Cc}\u2028\u2029]/gu,' '))}:null;
   add(slackId,at,{task:task.id,title:titles.get(task.id)??null,request,current:task.currentRequest??null,archived:false,report});
  }
 }
 for(const {id,task,request,at} of (archive.slackRoutes??[]).toSorted((a,b)=>a.task.localeCompare(b.task,'en'))){
  add(id,at,{task,title:null,request,current:null,archived:true,report:null});
 }
 return index;
}

function askState(mark,record,broken){
 if(!record||record.error||record.ambiguous||record.open?.openId!==mark.openId||(!record.answer&&broken.has(mark.ask)))return 'missing';
 if(record.answer?.withdrawn)return 'withdrawn';
 return record.answer?'answered':'waiting';
}

function reportStage(record,{tasks,events,emitted}){
 let received=null,woken=null,confirmed=null;
 for(const {id,report} of slackReports(record,tasks)){
  const key=reportKey(id,report);
  received=earliest(received,report.at);
  if(events.seen.has(key))confirmed=earliest(confirmed,new Date(events.seen.get(key)).toISOString());
  else woken=earliest(woken,emitted.get(key));
 }
 if(woken)return {stage:'woken',stageAt:woken};
 if(confirmed)return {stage:'unrecorded',stageAt:confirmed};
 return {stage:'received',stageAt:received};
}

function classify(record,context){
 const {id,url,from,channel,postedAt,postedUntil,count,needs,summary}=record;
 const {index,triage,seen,asks,broken}=context,entry=index.get(id),mark=triage.marks.get(id);
 const item={id,url,from,channel,postedAt,postedUntil,count,needs,summary:short(summary),routes:entry?.routes??[],ask:null,reason:null};
 if(record.replied||mark?.kind==='replied')return {...item,stage:'replied',stageAt:mark?.kind==='replied'?mark.at:null};
 if(entry)return {...item,stage:'routed',stageAt:entry.at};
 if(mark?.kind==='ask')return {...item,stage:'ask',stageAt:mark.at,ask:{number:mark.ask,state:askState(mark,asks.get(mark.ask),broken)}};
 if(mark?.kind==='no-reply')return {...item,stage:'no-reply',stageAt:mark.at,reason:mark.reason};
 if(seen?.has(id))return {...item,stage:'seen',stageAt:seen.get(id)};
 return {...item,...reportStage(record,context)};
}

/** @returns {import('../contract.js').SlackIntake|null} */
export function buildSlackIntake({source,now,limits,seen,triage,events,archive,tasks=[],titles=new Map(),cosRecords=[],cosBrokenAsks=[]}){
 if(!source||source.kind==='missing')return null;
 if(source.kind==='error')return {ok:false,reason:source.reason};
 if(!triage?.ok||!events?.ok||!archive?.ok)return {ok:false,reason:'CoS の記録を読めません'};
 const {slackWindowMs}={...CHECK,...limits},emitted=new Map();
 for(const batch of events.batches)for(const key of batch.keys)emitted.set(key,earliest(emitted.get(key),batch.emittedAt));
 const context={tasks,triage,seen,events,emitted,index:routeIndex(tasks,titles,archive),
  asks:new Map(cosRecords.map(r=>[r.number,r])),broken:new Set(cosBrokenAsks)};
 const counts=Object.fromEntries(SLACK_STAGES.map(stage=>[stage,0])),pending=[],processed=[];
 let latest=null,oldestPendingAt=null;
 for(const record of source.records){
  const postedAt=lastPost(record),age=Number(now)-Date.parse(postedAt);
  if(!['me','group'].includes(record.needs)||age<0||age>slackWindowMs)continue;
  const item=classify(record,context),{stage,from,channel}=item;
  counts[stage]++;
  if(!latest||Date.parse(postedAt)>Date.parse(latest.postedAt))latest={postedAt,from,channel,stage};
  if(['received','woken','unrecorded'].includes(stage)||['missing','withdrawn'].includes(item.ask?.state)){
   pending.push(item);oldestPendingAt=earliest(oldestPendingAt,postedAt);
  }else processed.push(item);
 }
 const newest=(a,b)=>Date.parse(lastPost(b))-Date.parse(lastPost(a))||a.id.localeCompare(b.id,'en');
 const all=pending.sort(newest).concat(processed.sort(newest)),items=all.slice(0,LIMITS.slackItems);
 return {ok:true,counts,pending:pending.length,oldestPendingAt,latest,items,omitted:all.length-items.length,partial:Boolean(archive.slackUnreadable?.length)};
}
