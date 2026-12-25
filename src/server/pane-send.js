import {createHash} from 'node:crypto';
import {VALID_ID,LIMITS} from '../contract.js';import {parseHerdr} from '../parse/herdr.js';import {readGuardedJson} from './answer.js';import {paneSendReasons,paneSendToken} from '../answer/pane-send.js';import {checkPaneSend,paneSendText} from '../../public/pane-send-text.js';
const reasons={...paneSendReasons,already_answered:'この問いは答え済みです',not_pane_only:'この問いは「答える」で答えます',target_changed:'問いか宛先が変わりました。開き直してください',text_mismatch:'打ち込む文が変わりました。開き直してください',sending:'この pane に打ち込んでいる最中です'};
const busy={working:'主担当が動いています。止まってから送ってください',blocked:'主担当が許可の確認で止まっています。先にその確認に答えてください',unknown:'主担当の状態を読めません。場所を開いて確かめてください'};
reasons.already_queued='予約済みです。直すときは取り消してください';
reasons.not_queued='予約が見つかりません';
const sha256=text=>createHash('sha256').update(text).digest('hex');
const time=now=>new Date(now()).toISOString();
const ready=status=>['idle','done'].includes(status);
const reply=(status,body,code=body.reason??body.code)=>({status,body,code});
const reject=(reason,status)=>reply(409,{code:'not_sendable',reason,error:status?busy[status]:reasons[reason]??'この問いには送れません',...(status?{status}:{})});
const audit=(action,e,outcome)=>`${action} ${e.taskId} ${e.ask} ${e.paneId} ${e.textSha256.slice(0,8)} ${outcome}${e.via==='remote'?' via=remote':''}`;
const validTarget=i=>typeof i?.taskId==='string'&&VALID_ID.test(i.taskId)&&Number.isInteger(i.ask)&&i.ask>=1&&i.ask<=9999&&typeof i.token==='string'&&/^[a-f0-9]{64}$/.test(i.token);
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
async function guarded(ctx){
 const {req,res,access,permissions,answers,send}=ctx;
 return readGuardedJson({req,res,access,allowed:permissions.paneSend,answers,send,operate:true});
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
 if(!validTarget(input)||Object.keys(input).some(k=>!['taskId','ask','token'].includes(k)))return send(res,400,{error:'送信の形が不正です'});
 const queue=answers.paneQueue;
 const match=queue&&[...queue.entries()].find(([,e])=>e.taskId===input.taskId&&e.ask===input.ask&&e.token===input.token);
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
 try{board=await refresh();}catch{board=null;}
 if(!board||board.ledger?.ok===false)return reply(502,{code:'board_unreadable',sent:false,error:'台帳を読めません'});
 const card=[...(board.drafts??[]),...board.columns.flatMap(c=>c.cards)].find(c=>c.kind==='task'&&c.id===input.taskId);
 const ask=card?.asks?.find(a=>a.number===input.ask);
 if(input.taskId==='cos'||!ask)return reply(404,{error:'問いが見つかりません'},'missing');
 if(ask.answered)return reject('already_answered');
 const view=ask.paneSend;
 if(!view)return reject('not_pane_only');
 if(view.attempt||!view.sendable)return reject(view.code);
 if(view.token!==input.token)return reject('target_changed');
 const e={...input,paneId:view.paneId,openId:ask.openId};
 const key=`${e.taskId}:${e.ask}:${e.openId}`;
 async function checked(){
  const old=answers.paneQueue?.entries().get(key);
  if(!delivery&&old){
   if(old.token===e.token)return reject('already_queued');
   await answers.paneQueue.remove(key);invalidate();
  }
  if(!board.turns?.some(t=>t.key===`ask:${e.taskId}:${ask.file}`&&t.leadPaneId===e.paneId))return reject('not_waiting');
  const data={...ask,choice:e.choice,note:e.note};
  const error=checkPaneSend(data);if(error)return reply(400,{code:'invalid_input',error});
  const text=paneSendText(data);if(sha256(text)!==e.textSha256)return reject('text_mismatch');
  const result=await sendChecked(ctx,e,view,key,text,delivery);
  if(!delivery||result.status===200){
   const outcome=result.status===202?'queued':result.status===200?(result.body.moved?'moved':'accepted'):result.code==='herdr_unknown'?'unknown':result.refused?'failed':'refused';
   log(`${time(now)} ${audit('pane-send',e,outcome)}${delivery?' queued':''}`);
  }
  return result;
 }
 // POST learns the pane from this board. Delivery already holds it across refresh.
 return delivery?checked():withPane(sending,e.paneId,checked);
}
async function sendChecked({answers,herdr,now,invalidate},e,view,key,text,delivery){
 const {taskId,ask,openId,paneId,textSha256}=e;
 const current=await agents(herdr);
 if(!current)return reply(502,{code:'herdr_failed',sent:false,error:'主担当の一覧を取得できません'});
 const matches=current.filter(a=>a.name===taskId),agent=matches[0];
 if(matches.length!==1||agent.pane_id!==paneId||agent.workspace_id!==view.workspaceId||view.terminalId!==null&&agent.terminal_id!==view.terminalId||agent.agent!=='claude')return reject('target_changed');
 if(!agent.agent_session?.trim())return reject('session_unknown');
 if(paneSendToken({taskId,number:ask,openId,workspaceId:agent.workspace_id,paneId,terminalId:agent.terminal_id,session:agent.agent_session})!==e.token)return reject('target_changed');
 const before=agent.agent_status;
 if(!ready(before)){
  if(delivery||!answers.paneQueue||!['working','blocked'].includes(before))return reject('pane_busy',before);
  const start=now(),at=new Date(start).toISOString(),expiresAt=new Date(start+LIMITS.paneQueueTtlMs).toISOString();
  const added=await answers.paneQueue.add({...e,version:1,at,expiresAt});
  if(!added.created)return reject('already_queued');
  invalidate();return reply(202,{queued:true,at:time(now),expiresAt});
 }
 if(delivery&&Date.parse(e.expiresAt)<=now())return reject('expired');
 let claimed;
 try{claimed=await answers.paneSends.claim({taskId,ask,openId,paneId,workspaceId:view.workspaceId,textSha256,at:time(now)});}
 catch{return reply(500,{error:'保存先を確認してください'},'claim_failed');}
 if(!claimed.created)return reject(claimed.entry?.state==='sent'?'already_sent':'send_unknown');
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
const dropReasons={expired:'予約から24時間たちました',missing:'問いが見つかりません',prompt_refused:'Herdr が入力を断りました',herdr_unknown:reasons.send_unknown,invalid_input:'入力を確認してください'};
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
 const counts=new WeakMap(),cleanup=new WeakSet();
 let timer,running,stopped=false,previousFailures=new Set(),failures;
 function failure(message){
  if(!previousFailures.has(message))log(message);
  failures.add(message);
 }
 async function finish(queue,key,e,code){
  counts.delete(e);
  queue.hold(key);
  try{await queue.remove(key);invalidate();}
  catch{cleanup.add(queue.entries().get(key));failure(audit('pane-send-queue',e,'remove failed'));}
  if(code)await reportPaneDrop(ctx,e,code);
 }
 async function poll(){
  const queue=answers?.paneQueue;
  if(!queue||stopped)return;
  const records=answers.paneSends?.entries();
  for(const [key,e] of queue.entries()){
   if(stopped)return;
   if(sending.has(e.paneId))continue;
   const expired=Date.parse(e.expiresAt)<=now();
   if(!expired&&!records?.has(key)&&!(e.held&&cleanup.has(e)))continue;
   if(queue.entries().get(key)!==e)continue;
   await withPane(sending,e.paneId,()=>finish(queue,key,e,expired&&!cleanup.has(e)?'expired':null));
  }
  const entries=queue.entries();
  if(![...entries.values()].some(e=>!e.held))return;
  const list=await agents(herdr);
  if(!list){failure('pane-send-queue 一覧を取得できません');return;}
  let candidate;
  for(const [key,e] of entries){
   if(e.held)continue;
   const matches=list.filter(a=>a.name===e.taskId);
   const idle=matches.length===1&&matches[0].pane_id===e.paneId&&ready(matches[0].agent_status);
   const count=idle?(counts.get(e)??0)+1:0;
   counts.set(e,count);
   if(count>=2&&!sending.has(e.paneId)&&(!candidate||e.at<candidate.e.at))candidate={key,e};
  }
  if(!candidate||stopped)return;
  const {key,e}=candidate;
  await withPane(sending,e.paneId,async()=>{
   if(queue.entries().get(key)!==e)return;
   const result=await attempt(ctx,e,true);
   if(waitCodes.has(result.code)){counts.set(e,-10);return;}
   const silent=result.status===200||['already_sent','send_unknown'].includes(result.code);
   await finish(queue,key,e,silent?null:result.code);
  });
 }
 function schedule(){
  if(stopped||running||timer||!answers?.paneQueue?.entries().size)return;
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
 return {schedule,tick,stop(){stopped=true;clearTimeout(timer);return running;}};
}
