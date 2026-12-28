import {sentMismatch} from '../io/pane-send-queue.js';
import {createHash,randomUUID} from 'node:crypto';
import {VALID_ID,VALID_UUID,LIMITS} from '../contract.js';import {parseHerdr} from '../parse/herdr.js';import {readGuardedJson} from './answer.js';import {paneSendReasons,paneSendToken} from '../answer/pane-send.js';import {checkPaneSend,paneSendText} from '../../public/pane-send-text.js';
const reasons={...paneSendReasons,already_answered:'この問いは答え済みです',not_pane_only:'この問いは「答える」で答えます',target_changed:'問いか宛先が変わりました。開き直してください',text_mismatch:'打ち込む文が変わりました。開き直してください',sending:'この pane に打ち込んでいる最中です'};
const busy={working:'主担当が動いています。止まってから送ってください',blocked:'主担当が許可の確認で止まっています。先にその確認に答えてください',unknown:'主担当の状態を読めません。場所を開いて確かめてください'};
reasons.already_queued='予約済みです。直すときは取り消してください';
reasons.not_queued='予約が見つかりません';
const sha256=text=>createHash('sha256').update(text).digest('hex');
const time=now=>new Date(now()).toISOString();
const ready=status=>['idle','done'].includes(status);
const reply=(status,body,code=body.reason??body.code)=>({status,body,code});
const reject=(reason,status)=>reply(409,{code:'not_sendable',reason,error:status?busy[status]:reasons[reason]??'この問いには送れません',...(status?{status}:{})});
const audit=(action,e,outcome)=>`${action} ${e.taskId} ${e.ask} ${e.paneId} ${e.textSha256.slice(0,8)} ${outcome}${e.round>1?' round='+e.round:''}${e.via==='remote'?' via=remote':''}`;
const validTarget=i=>typeof i?.taskId==='string'&&VALID_ID.test(i.taskId)&&Number.isInteger(i.ask)&&i.ask>=1&&i.ask<=9999&&typeof i.token==='string'&&/^[a-f0-9]{64}$/.test(i.token);
function destinationToken(e,agent){
 if(!agent?.agent_session?.trim())return null;
 return paneSendToken({round:e.round,taskId:e.taskId,number:e.ask,openId:e.openId,workspaceId:agent.workspace_id,
  paneId:agent.pane_id,terminalId:agent.terminal_id,session:agent.agent_session});
}
async function agents(herdr){
 try{
  const list=await herdr.list('agent'),parsed=list.ok&&parseHerdr(list.stdout,'agents');
  if(parsed&&!parsed.errors.length&&!parsed.dropped)return parsed.value;
 }catch{/* Do not expose Herdr output. */}
 return null;
}
async function withPane(sending,paneId,work){
 if(sending.has(paneId))return reject('sending');
 sending.add(paneId);
 try{return await work();}finally{sending.delete(paneId);}
}
const stopping=ctx=>ctx.stopping?.()||ctx.answers.paneQueue?.stopping;
const unavailable=()=>reply(503,{code:'queue_stopping',sent:false,error:'サーバーを終了しています。開き直してください'});
async function guarded(ctx){
 const {req,res,access,permissions,answers,send}=ctx;
 const checked=await readGuardedJson({req,res,access,allowed:permissions.paneSend,answers,send,operate:true});
 if(checked&&stopping(ctx)){
  const {status,body}=unavailable();
  send(res,status,body);return;
 }
 return checked;
}
export async function paneSendRequest(ctx){
 const checked=await guarded(ctx);if(!checked)return;
 const {input}=checked,{res,send}=ctx;
 if(!validTarget(input)||!(input.choice===null||Number.isInteger(input.choice))||typeof input.note!=='string'||typeof input.text!=='string')return send(res,400,{error:'送信の形が不正です'});
 const {taskId,ask,token,choice,note,text}=input;
 const result=await attempt(ctx,{taskId,ask,token,choice,note,textSha256:sha256(text),via:ctx.access.via});
 if(result.status===202)ctx.schedule();
 return send(res,result.status,result.body);
}
export async function paneSendCancelRequest(ctx){
 const checked=await guarded(ctx);if(!checked)return;
 const {input}=checked,{answers,res,send,invalidate,log,now,sending,access}=ctx;
 if(!validTarget(input)||typeof input.queueId!=='string'||!VALID_UUID.test(input.queueId)||Object.keys(input).some(k=>!['taskId','ask','token','queueId'].includes(k)))return send(res,400,{error:'送信の形が不正です'});
 const queue=answers.paneQueue;
 const match=queue&&[...queue.entries()].find(([,e])=>e.taskId===input.taskId&&e.ask===input.ask&&e.token===input.token&&e.queueId===input.queueId);
 if(!match)return send(res,409,reject('not_queued').body);
 const [key,e]=match;
 const result=await withPane(sending,e.paneId,async()=>{
  queue.hold(key);
  try{await queue.remove(key);}catch{return reply(500,{error:'予約を消せませんでした。もう一度取り消してください'});}
  invalidate();return reply(200,{cancelled:true,at:time(now)});
 });
 log(audit('pane-send-cancel',{...e,via:access.via},result.status===200?'cancelled':'failed'));
 return send(res,result.status,result.body);
}

async function attempt(ctx,input,delivery=false){
 const {refresh,sending,answers,invalidate,now,log}=ctx;
 let board;
 try{
  await answers.paneSends?.reload(input);
  board=await refresh();
 }catch{board=null;}
 if(!delivery&&stopping(ctx))return unavailable();
 if(!board||board.ledger?.ok===false)return reply(502,{code:'board_unreadable',sent:false,error:'台帳を読めません'});
 const card=[...(board.drafts??[]),...board.columns.flatMap(c=>c.cards)].find(c=>c.kind==='task'&&c.id===input.taskId);
 const ask=card?.asks?.find(a=>a.number===input.ask);
 if(delivery&&(!ask||ask.error||ask.state==='error'))return reject('record_error');
 if(input.taskId==='cos'||!ask)return reply(404,{error:'問いが見つかりません'},'missing');
 if(delivery&&input.openId!==ask.openId)return reject(ask.openId?'ask_changed':'record_error');
 if(ask.answered)return reject('already_answered');
 const view=ask.paneSend;
 if(!view)return reject('not_pane_only');
 if(delivery&&view.attempt)return reject(view.attempt.state==='sent'?'already_sent':'send_unknown');
 if(!view.sendable)return reject(view.code);
 if(view.token!==input.token)return reject(delivery?'session_unknown':'target_changed');
 const e={...input,round:view.round??1,paneId:view.paneId,openId:ask.openId};
 const key=`${e.taskId}:${e.ask}:${e.openId}`;
 async function checked(){
  const old=answers.paneQueue?.entries().get(key);
  if(!delivery&&old&&(e.round>1||old.token===e.token))return reject('already_queued');
  if(!board.turns?.some(t=>t.key===`ask:${e.taskId}:${ask.file}`&&t.leadPaneId===e.paneId))return reject('not_waiting');
  const data={...ask,choice:e.choice,note:e.note};
  const error=checkPaneSend(data);if(error)return reply(400,{code:'invalid_input',error});
  const text=paneSendText(data);if(sha256(text)!==e.textSha256)return reject('text_mismatch');
  if(e.round>1&&answers.paneSends.entries().get(key)?.sentHashes.includes(e.textSha256))return reject('same_text');
  const result=await sendChecked(ctx,e,view,key,text,delivery,old);
  if(!delivery||result.status===200){
   const outcome=result.status===202?'queued':result.status===200?(result.body.moved?'moved':'accepted'):result.code==='herdr_unknown'?'unknown':result.refused?'failed':'refused';
   log(`${time(now)} ${audit('pane-send',e,outcome)}${delivery?' queued':''}`);
  }
  return result;
 }
 // POST learns the pane from this board. Delivery already holds it across refresh.
 return delivery?checked():withPane(sending,e.paneId,checked);
}
async function sendChecked(ctx,e,view,key,text,delivery,old){
 const {answers,herdr,now,invalidate,log,sending}=ctx;
 const {taskId,ask,openId,paneId,textSha256}=e;
 const current=await agents(herdr);
 if(!delivery&&stopping(ctx))return unavailable();
 if(!current)return reply(502,{code:'herdr_failed',sent:false,error:'主担当の一覧を取得できません'});
 const matches=current.filter(a=>a.name===taskId),agent=matches[0];
 if(matches.length!==1||agent.pane_id!==paneId||agent.workspace_id!==view.workspaceId||view.terminalId!==null&&agent.terminal_id!==view.terminalId||agent.agent!=='claude')return reject('target_changed');
 if(!agent.agent_session?.trim())return reject('session_unknown');
 if(destinationToken(e,agent)!==e.token)return reject('target_changed');
 const before=agent.agent_status;
 if(!ready(before)&&(delivery||e.round>1||!answers.paneQueue||!['working','blocked'].includes(before)))return reject('pane_busy',before);
 if(delivery&&Date.parse(e.expiresAt)<=now())return reject('expired');
 const previous=delivery?undefined:old;
 async function prepare(){
  const queue=answers.paneQueue;
  if(!delivery&&queue?.entries().get(key)!==previous)return reject('target_changed');
  const replaced=()=>{if(previous)log(audit('pane-send-queue',previous,'replaced'));};
  let claimed;
  try{
   if(!ready(before)){
    const queueId=randomUUID();
    const start=now(),at=new Date(start).toISOString(),expiresAt=new Date(start+LIMITS.paneQueueTtlMs).toISOString();
    const {choice,note,token,via}=e;
    const added=await queue.add({taskId,ask,openId,paneId,textSha256,choice,note,token,via,queueId,version:1,at,expiresAt},previous);
    if(!added.created)return reject('already_queued');
    replaced();invalidate();return reply(202,{queued:true,queueId,at:time(now),expiresAt});
   }
   const claim=async()=>{
    claimed=await answers.paneSends.claim({round:e.round,choice:e.choice,taskId,ask,openId,paneId,workspaceId:view.workspaceId,textSha256,at:time(now)});
    return claimed.created;
   };
   if(previous)await queue.remove(key,claim);
   else await claim();
  }catch(error){
   if(claimed?.created)await answers.paneSends.release(key);
   if(error.code==='queue_stopping')return unavailable();
   return reply(500,{error:'保存先を確認してください'},'claim_failed');
  }
  if(!claimed.created)return reject(claimed.entry?.state==='sent'?'already_sent':'send_unknown');
  replaced();
 }
 const resultBeforeSend=previous&&previous.paneId!==paneId?await withPane(sending,previous.paneId,prepare):await prepare();
 if(resultBeforeSend)return resultBeforeSend;
 if(delivery&&Date.parse(e.expiresAt)<=now()){
  await answers.paneSends.release(key);invalidate();return reject('expired');
 }
 invalidate();
 let result;try{result=await herdr.prompt(paneId,text);}catch{result={ok:false,sent:null};}
 if(result.ok)await answers.paneSends.settle(key,{state:'sent',moved:result.moved});
 else if(result.sent===false)await answers.paneSends.release(key);
 invalidate();
 const after=delivery?'unknown':(await agents(herdr))?.find(a=>a.pane_id===paneId)?.agent_status??'unknown';
 if(result.ok)return reply(200,{sent:true,moved:result.moved,before,after,paneId});
 if(result.sent!==false)return reply(502,{code:'herdr_unknown',sent:null,error:reasons.send_unknown});
 const refused=result.code==='agent_blocked'?reject('pane_busy','blocked'):
  reply(502,{code:'herdr_failed',sent:false,error:'Herdr が入力を断りました'},result.code==='agent_not_ready'?'pane_busy':'prompt_refused');
 return {...refused,refused:true};
}

const waitCodes=new Set(['disabled','lead_missing','session_unknown','record_error','not_waiting','pane_busy','sending','board_unreadable','herdr_failed','claim_failed']);
const dropReasons={sent_mismatch:'別の文が送信済みです',expired:'予約から24時間たちました',missing:'問いが見つかりません',prompt_refused:'Herdr が入力を断りました',herdr_unknown:reasons.send_unknown,invalid_input:'入力を確認してください'};
export async function reportPaneDrop({notify,herdr,log},e,code){
  log(audit('pane-send-queue',e,code==='expired'?code:'dropped:'+code));
  if(notify==='none')return;
  const reason=dropReasons[code]??reasons[code]??'問いを確認してください';
  try{
   const result=await herdr.notify({title:'予約した答えを届けられませんでした',body:`${e.taskId} ask/${e.ask}: ${reason}`,sound:notify==='herdr-silent'?'none':'request'});
   if(result.ok)return;
  }catch{/* Never retry a notification. */}
  log(audit('pane-send-queue',e,'notify failed'));
 }
export function createPaneQueuePoller(ctx,interval){
 const {answers,herdr,now,sending,invalidate,log}=ctx;
 // Frozen entries retain identity only until cancellation, replacement or hold.
 const attempts=new WeakMap(),cleanup=new WeakSet();
 let observations=new WeakMap();
 let timer,running,stopped=false,previousFailures=new Set(),failures;
 function failure(message){
  if(!previousFailures.has(message))log(message);
  failures.add(message);
 }
 async function finish(queue,key,e,code){
  observations.delete(e);
  queue.hold(key);
  try{await queue.remove(key);invalidate();}
  catch{cleanup.add(queue.entries().get(key));failure(audit('pane-send-queue',e,'remove failed'));}
  if(code)await reportPaneDrop(ctx,e,code);
 }
 async function reconcile(queue,key,e,record){
  if(cleanup.has(e))return finish(queue,key,e,null);
  if(record?.state==='unknown'){
   record=await answers.paneSends.reload(e);
   if(record?.state!=='unknown')invalidate();
  }
  if(record?.state==='sent')return finish(queue,key,e,sentMismatch(e,record)?'sent_mismatch':null);
  if(record){
   if(now()-Date.parse(record.at)>LIMITS.paneClaimGraceMs)await finish(queue,key,e,'send_unknown');
   return;
  }
  if(Date.parse(e.expiresAt)<=now())await finish(queue,key,e,'expired');
 }
 async function poll(){
  if(stopped)return;
  if(!answers?.paneQueue&&answers?.retryPaneQueue){
   const queue=await answers.retryPaneQueue();
   if(!queue)return;
   if(stopped)return queue.close();
   answers.paneQueue=queue;
   invalidate();await ctx.refresh();
  }
  const queue=answers?.paneQueue;
  if(!queue||stopped)return;
  const records=answers.paneSends?.entries(),entries=new Map();
  for(const [key,e] of queue.entries()){
   if(stopped)return;
   const record=records?.get(key);
   if(record||cleanup.has(e)||Date.parse(e.expiresAt)<=now()){
    observations.delete(e);
    if(!sending.has(e.paneId)&&queue.entries().get(key)===e)
     await withPane(sending,e.paneId,()=>reconcile(queue,key,e,record));
   }else if(!e.held)entries.set(key,e);
  }
  if(!entries.size||stopped)return;
  const list=await agents(herdr);
  if(!list){observations=new WeakMap();failure('pane-send-queue 一覧を取得できません');return;}
  let candidate;
  for(const [key,e] of entries){
   if(stopped)return;
   const matches=list.filter(a=>a.name===e.taskId);
   const agent=matches.length===1?matches[0]:null;
   const token=destinationToken(e,agent);
   const mismatch=token&&token!==e.token?token:null;
   const idle=token===e.token&&agent.pane_id===e.paneId&&agent.agent==='claude'&&ready(agent.agent_status);
   const previous=observations.get(e);
   observations.set(e,{idle,mismatch});
   if(sending.has(e.paneId))continue;
   if(mismatch&&previous?.mismatch===mismatch){
    if(queue.entries().get(key)===e)await withPane(sending,e.paneId,()=>finish(queue,key,e,'target_changed'));
    continue;
   }
   const retry=attempts.get(e);
   if(!idle||!previous?.idle||retry?.nextAttemptAt>now())continue;
   const last=retry?.lastAttemptAt??-Infinity;
   if(!candidate||last<candidate.last||last===candidate.last&&e.at<candidate.e.at)candidate={key,e,last};
  }
  if(!candidate||stopped)return;
  const {key,e}=candidate;
  await withPane(sending,e.paneId,async()=>{
   if(queue.entries().get(key)!==e)return;
   const lastAttemptAt=now();
   const result=await attempt(ctx,e,true);
   if(['send_unknown','already_sent'].includes(result.code))return reconcile(queue,key,e,answers.paneSends.entries().get(key));
   if(waitCodes.has(result.code)||result.code==='target_changed'){
    attempts.set(e,{lastAttemptAt,nextAttemptAt:now()+LIMITS.paneQueueRetryMs});return;
   }
   await finish(queue,key,e,result.status===200?null:result.code);
  });
 }
 function schedule(){
  if(stopped||running||timer||(!answers?.retryPaneQueue&&!answers?.paneQueue?.entries().size))return;
  timer=setTimeout(tick,interval);timer.unref();
 }
 function tick(){
  if(running)return running;
  clearTimeout(timer);timer=null;
  failures=new Set();
  running=poll().catch(()=>failure('pane-send-queue 巡回に失敗しました')).finally(()=>{
   previousFailures=failures;running=null;schedule();
  });
  return running;
 }
 return {schedule,tick,stopping:()=>stopped,stop(){stopped=true;clearTimeout(timer);return running;}};
}
