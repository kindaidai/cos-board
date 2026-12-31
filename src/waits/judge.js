import {WAITS} from '../contract.js';
import {thread,slackTimestamp} from './log.js';
import {ownership,prId,resolver,reviewHints} from './owner.js';

export const slackEnabled=c=>Boolean(c.slack?.enabled && c.slack.keychainService);
const pending={status:'未達'};
const met=(time,label,silent=false)=>({status:'達成',time,label,silent});
const unknown=(reason,start)=>({status:'不明',reason,start});

function problem(f,now,limits){
  const expires=Number.isFinite(f?.okAt)?f.okAt+limits.factMaxAgeMs:Infinity;
  if(f?.error)return unknown(f.error,Math.min(f.failedAt??0,expires));
  if(expires===Infinity)return unknown('未取得');
  if(now>=expires)return unknown('控えが古い',expires);
}

function evaluate(w,{facts,config,now,limits}){
  if(w.kind==='manual')return pending;
  if(w.kind==='datetime')return Date.parse(w.due)<=now?met(Date.parse(w.due),'時刻'):pending;
  if(w.kind==='slack-reply'){
    if(!slackEnabled(config))return pending;
    const f=facts.threads?.[thread(w.url).key];
    const error=problem(f,now,limits);
    if(error)return error;
    const since=slackTimestamp(w.since);
    if(f.oldest>since || !Array.isArray(f.messages))return unknown('依頼時刻からの返信が未取得');
    const reply=f.messages.find(m=>m.user!==config.slack.selfUserId && (!w.from.length || w.from.includes(m.user))
      && m.ts>since);
    return reply?met(Number(reply.ts)*1000,'返事'):pending;
  }
  const f=facts.prs?.[w.url];
  const error=problem(f,now,limits);
  if(error)return error;
  if(f.state==='CLOSED')return met(f.closed,'閉じられた');
  if(w.expect==='review'){
    if(f.state==='MERGED')return met(f.merged,'マージ');
    return f.review>(Date.parse(w.since)||0)?met(f.review,w.since?'レビュー':'レビュー（頼んだ時刻が不明）',f.mine):pending;
  }
  if(f.state!=='MERGED')return pending;
  if(w.expect==='merged')return met(f.merged,'マージ');
  if(f.released)return met(f.released,'本番反映');
  return problem(f.compare,now,limits)??pending;
}

function patrol({tasks,facts,config,log,limits,now},open,unmetPrs){
  const rows=[],prs=facts.prs??{};
  const refs=resolver(config,Object.keys(prs));
  const hints=[...open.filter(w=>w.expect==='review'),...tasks.flatMap(t=>reviewHints(t,refs))];
  for(const [url,f] of Object.entries(prs)){
    const id=prId(url);
    if(problem(f,now,limits) || f.state!=='OPEN' || log.snoozes.get(id)>now)continue;
    const hint=hints.filter(h=>h.url===url && h.since && !(f.review>Date.parse(h.since))
      && now-Date.parse(h.since)>=limits.noReviewerMs).sort((a,b)=>Date.parse(b.since)-Date.parse(a.since))[0];
    if(hint && !f.draft && f.requests===0){
      rows.push({kind:'pr-no-reviewer',id,impact:hint.impact,time:Date.parse(hint.since)+limits.noReviewerMs,
        message:'レビュー待ち（'+hint.since+' から）なのに、人のレビュアーがいない '+(hint.task??'')+' '+url});
    }
    if(!f.mine || !config.owners?.includes(id.split('/')[0]) || unmetPrs.has(url)
      || !(now-f.activity>=limits.prIdleMs))continue;
    const {owned,candidates}=ownership(url,tasks,refs,log.assigned.get(id));
    if(!owned)rows.push({kind:'pr-idle',id,time:f.activity+limits.prIdleMs,
      message:'担当のいない自分の PR に、人の動きが '+Math.floor((now-f.activity)/86400000)+' 日無い: '+
        (f.title??'')+' '+url+(candidates.length?' 名前が出てくる担当: '+candidates.join('、'):'')});
  }
  return rows;
}

export function judge({now,log,tasks=[],facts={},config={},limits=WAITS}){
  const input={now,log,tasks,facts,config,limits};
  const open=[...log.waits.values()].filter(w=>!w.closed);
  const results=new Map(open.map(w=>[w.id,evaluate(w,input)]));
  const unmetPrs=new Set(open.filter(w=>w.kind==='pr' && results.get(w.id).status!=='達成').map(w=>w.url));
  const rows=patrol(input,open,unmetPrs),list=[],unread=[];
  const noReviewer=new Set(rows.filter(r=>r.kind==='pr-no-reviewer').map(r=>r.id));
  for(const w of log.waits.values()){
    const sleeping=tasks.some(t=>t.id===w.task);
    const result=results.get(w.id)??pending;
    const why=result.reason?'不明（'+result.reason+'）':result.label??result.status;
    const detail=w.what+' → '+w.then+(w.ref?'［'+w.ref+'］':'')+(w.url?' '+w.url:'');
    list.push({id:w.id,kind:w.kind,task:w.task,closed:w.closed,message:(w.closed?'終了':(sleeping?'休止 ':'')+why)+' '+w.look+' '+detail});
    if(w.closed || sleeping)continue;
    const start=Math.max(Date.parse(w.at),result.start??0,log.seals.get(w.task)??0);
    if(result.reason && now-start>=limits.unknownGraceMs)unread.push(w);
    const due=Date.parse(w.look)<=now,done=result.status==='達成';
    if(done?(result.silent || (w.snoozed && !(result.time>Date.parse(w.snoozed)) && !due)):!due)continue;
    const pr=w.kind==='pr'?prId(w.url):null;
    if(!done && noReviewer.has(pr))continue;
    rows.push({id:w.id,kind:done?'wait-met':'wait-stale',pr,impact:w.impact,origin:w.origin,
      datetime:w.kind==='datetime',time:done?result.time:Date.parse(w.look),
      message:(done?'待っていたことが起きた':'見る時機を過ぎた')+'（'+why+'）: '+detail+
        (done?' 済んだら cos-waits close '+w.id:'')});
  }
  if(unread.length){
    const n=unread.filter(w=>w.kind==='pr').length;
    rows.push({kind:'check-error',id:'waits-unknown',time:now,message:'不明 '+unread.length+' 件（Slack '+
      (unread.length-n)+'・PR '+n+'） '+unread.slice(0,5).map(w=>w.id).join(' ')});
  }
  if(facts.error || ((!facts.started || now-facts.started>=3600000) &&
    (config.owners?.length || open.some(w=>w.kind==='pr' || (w.kind==='slack-reply' && slackEnabled(config)))))){
    rows.push({kind:'check-error',id:'waits-refresh',time:now,message:facts.error??'読み取りが動いていません'});
  }
  return {rows,list};
}
