import {VALID_PANE} from '../contract.js';import {readGuardedJson} from './answer.js';import {permissionView} from '../judge/permission-view.js';import {permissionToken,permissionSendReasons as reasons} from '../answer/permission-send.js';
export async function permissionSendRequest({req,res,access,permissions,answers,herdr,refresh,invalidate,send,log,now,sending}){
 const guarded=await readGuardedJson({req,res,access,allowed:permissions.permissionSend,answers,send,operate:true});if(!guarded)return;const {input}=guarded;
 if(!input||Array.isArray(input)||Object.keys(input).some(k=>!['paneId','number','token'].includes(k))||typeof input.paneId!=='string'||!VALID_PANE.test(input.paneId)||!Number.isInteger(input.number)||input.number<1||input.number>9||typeof input.token!=='string'||!/^[a-f0-9]{64}$/.test(input.token))return send(res,400,{error:'送信の形が不正です'});
 const reject=reason=>send(res,409,{code:'not_sendable',reason,error:reasons[reason]});
 const board=await refresh(),turn=board.turns?.find(t=>t.key===`pane:${input.paneId}`),view=turn?.permissionSend;
 if(!turn)return send(res,404,{error:'許可の確認が見つかりません'});
 if(sending.has(input.paneId))return reject('sending');if(!view?.sendable)return reject(view?.code??'unreadable');if(view.token!==input.token)return reject('permission_changed');if(!turn.permission?.options.some(o=>o.number===input.number))return reject('option_missing');
 const paneId=input.paneId,ledger=answers.permissionSends;if(!ledger)return reject('disabled');sending.add(paneId);
 if(!ledger.claim(input.token,{number:input.number,at:new Date(now()).toISOString()})){sending.delete(paneId);return reject('already_sent');}
 let retain=false,outcome='refused';
 try{
  let screen,agent;try{screen=permissionView(await herdr.read(paneId,{lines:200}));const result=await herdr.agentGet(paneId);agent=result.ok?result.agent:null;}catch{return send(res,502,{code:'herdr_failed',sent:false,error:'確認を読み直せません'});}
  if(!screen.readable)return reject('unreadable');if(!agent||agent.pane_id!==paneId||agent.agent!=='claude'||agent.agent_status!=='blocked')return reject('not_blocked');
  if(agent.state_change_seq!==turn.permissionSeq||permissionToken({paneId,seq:agent.state_change_seq,permission:screen})!==input.token)return reject('permission_changed');
  // Sending may have happened even when the CLI throws or returns an unreadable response.
  retain=true;let result;try{result=await herdr.sendKey(paneId,String(input.number));}catch{result={ok:false,sent:null};}
  if(!result.ok){retain=result.sent!==false;outcome=retain?'unknown':'failed';return send(res,502,{code:retain?'herdr_unknown':'herdr_failed',sent:retain?null:false,error:retain?'番号を送れたか分かりません。続けては送りません':'Herdr が番号を断りました'});}
  let after='unknown';try{await herdr.agentWait(paneId);const current=await herdr.agentGet(paneId);if(current.ok&&['working','idle','done','blocked'].includes(current.agent.agent_status))after=current.agent.agent_status;}catch{/* Display only. */}
  const left=['working','idle','done'].includes(after);ledger.settle(input.token,{left});outcome=left?'left':'blocked';return send(res,200,{sent:true,left,after,paneId});
 }finally{if(!retain)ledger.release(input.token);sending.delete(paneId);invalidate();log(`${new Date(now()).toISOString()} permission-send ${paneId} ${input.number} ${input.token.slice(0,8)} ${outcome}${access.via==='remote'?' via=remote':''}`);}
}
