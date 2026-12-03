import {createHash} from 'node:crypto';
import {VALID_ID} from '../contract.js';import {parseHerdr} from '../parse/herdr.js';import {readGuardedJson} from './answer.js';import {paneSendReasons,paneSendToken} from '../answer/pane-send.js';import {checkPaneSend,paneSendText} from '../../public/pane-send-text.js';
const reasons={...paneSendReasons,already_answered:'この問いは答え済みです',not_pane_only:'この問いは「答える」で答えます',target_changed:'問いか宛先が変わりました。開き直してください',text_mismatch:'打ち込む文が変わりました。開き直してください',sending:'この pane に打ち込んでいる最中です'};
const busy={working:'主担当が動いています。止まってから送ってください',blocked:'主担当が許可の確認で止まっています。先にその確認に答えてください',unknown:'主担当の状態を読めません。場所を開いて確かめてください'};
export async function paneSendRequest({req,res,access,permissions,answers,herdr,refresh,invalidate,send,log,now,sending}){
 const guarded=await readGuardedJson({req,res,access,allowed:permissions.paneSend,answers,send,operate:true});if(!guarded)return;const {input}=guarded;
 const reject=(reason,status)=>send(res,409,{code:'not_sendable',reason,error:status?busy[status]:reasons[reason]??'この問いには送れません',...(status?{status}:{})});
 if(!input||Array.isArray(input)||typeof input.taskId!=='string'||!VALID_ID.test(input.taskId)||!Number.isInteger(input.ask)||input.ask<1||input.ask>9999||typeof input.token!=='string'||!/^[a-f0-9]{64}$/.test(input.token)||!(input.choice===null||Number.isInteger(input.choice))||typeof input.note!=='string'||typeof input.text!=='string')return send(res,400,{error:'送信の形が不正です'});
 const board=await refresh(),card=[...(board.drafts??[]),...board.columns.flatMap(c=>c.cards)].find(c=>c.kind==='task'&&c.id===input.taskId),ask=card?.asks?.find(a=>a.number===input.ask);
 if(input.taskId==='cos'||!ask)return send(res,404,{error:'問いが見つかりません'});
 if(ask.answered)return reject('already_answered');const view=ask.paneSend;
 if(!view)return reject('not_pane_only');if(view.attempt||!view.sendable)return reject(view.code);
 if(view.token!==input.token)return reject('target_changed');
 if(!board.turns?.some(t=>t.key===`ask:${input.taskId}:${ask.file}`&&t.leadPaneId===view.paneId))return reject('not_waiting');
 const error=checkPaneSend({...ask,choice:input.choice,note:input.note});if(error)return send(res,400,{code:'invalid_input',error});
 const text=paneSendText({...ask,choice:input.choice,note:input.note});if(text!==input.text)return reject('text_mismatch');
 const paneId=view.paneId;if(sending.has(paneId))return reject('sending');sending.add(paneId);
 const hash=createHash('sha256').update(text).digest('hex'),key=`${input.taskId}:${input.ask}:${ask.openId}`;
 let outcome='refused';
 try{
  let listed;try{listed=await herdr.list('agent');}catch{return send(res,502,{code:'herdr_failed',sent:false,error:'主担当の一覧を取得できません'});}
  const current=listed.ok?parseHerdr(listed.stdout,'agents'):null;
  if(!current||current.errors.length||current.dropped)return send(res,502,{code:'herdr_failed',sent:false,error:'主担当の一覧を取得できません'});
  const agents=current.value.filter(a=>a.name===input.taskId),agent=agents[0];
  if(agents.length!==1||agent.pane_id!==paneId||agent.workspace_id!==view.workspaceId||view.terminalId!==null&&agent.terminal_id!==view.terminalId||agent.agent!=='claude')return reject('target_changed');
  if(typeof agent.agent_session!=='string'||!agent.agent_session.trim())return reject('session_unknown');
  if(paneSendToken({taskId:input.taskId,number:input.ask,openId:ask.openId,workspaceId:agent.workspace_id,paneId,terminalId:agent.terminal_id,session:agent.agent_session})!==input.token)return reject('target_changed');
  if(!['idle','done'].includes(agent.agent_status))return reject('pane_busy',busy[agent.agent_status]?agent.agent_status:'unknown');
  let claimed;try{claimed=await answers.paneSends.claim({taskId:input.taskId,ask:input.ask,openId:ask.openId,paneId,workspaceId:view.workspaceId,textSha256:hash,at:new Date(now()).toISOString()});}catch{return send(res,500,{error:'保存先を確認してください'});}
  if(!claimed.created)return reject(claimed.entry?.state==='sent'?'already_sent':'send_unknown');invalidate();
  let result;try{result=await herdr.prompt(paneId,text);}catch{result={ok:false,sent:null};}
  if(result.ok)await answers.paneSends.settle(key,{state:'sent',moved:result.moved});else if(result.sent===false)await answers.paneSends.release(key);invalidate();
  let after='unknown';try{const list=await herdr.list('agent'),parsed=list.ok?parseHerdr(list.stdout,'agents'):null;if(parsed&&!parsed.errors.length)after=parsed.value.find(a=>a.pane_id===paneId)?.agent_status??'unknown';}catch{/* Display only. */}
  outcome=result.ok?(result.moved?'moved':'accepted'):result.sent===false?'failed':'unknown';
  if(result.ok)return send(res,200,{sent:true,moved:result.moved,before:agent.agent_status,after,paneId});
  if(result.sent===false){if(result.code==='agent_blocked')return reject('pane_busy','blocked');return send(res,502,{code:'herdr_failed',sent:false,error:'Herdr が入力を断りました'});}
  return send(res,502,{code:'herdr_unknown',sent:null,error:reasons.send_unknown});
 }finally{sending.delete(paneId);log(`${new Date(now()).toISOString()} pane-send ${input.taskId} ${input.ask} ${paneId} ${hash.slice(0,8)} ${outcome}${access.via==='remote'?' via=remote':''}`);}
}
