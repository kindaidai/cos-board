import {createHash} from 'node:crypto';
import {leadAgent,isLeadSession} from '../judge/lead-agent.js';
import {taskInactive} from './task-inactive.js';
export const paneSendReasons={same_text:'この問いには同じ文をもう送っています。文を変えて送ってください',disabled:'ボードからの送信は有効になっていません',task_inactive:'このタスクは回答を受け付けていません',lead_missing:'記録に一致する主担当が居ません',session_unknown:'主担当の会話を確かめられません。Herdr の Claude Code 連携が要ります。場所を開いて直接書いてください',not_open:'主担当が問いを公開していません。場所を開いて直接書いてください',record_error:'問いの記録を読めません',open_stale:'問いを公開した主担当の会話が変わりました。場所を開いて確かめてください',mixed_protocol:'依頼の形で届いた答えがあります。場所を開いて確かめてください',ask_changed:'公開後に問いが書き換えられました',not_waiting:'この問いは、いま「あなたの番」にありません',already_sent:'ボードから打ち込み済みです。続きは場所を開いて確かめてください',send_unknown:'打ち込めたか分かりません。場所を開いて確かめてください。ボードからは送り直せません'};
export function paneResendable(entry){
 return entry?.state==='sent'&&entry.moved===true&&Object.hasOwn(entry,'choice')&&entry.choice===null&&(entry.round??1)<9999;
}
export function paneSendToken({taskId,number,openId,workspaceId,paneId,terminalId,session,round=1}){
 const parts=[1,taskId,number,openId,workspaceId,paneId,terminalId??'',session];
 if(round>1)parts.push(round);
 return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
export function paneSendEligibility({enabled,ledgerReady,row,state,lead,leadHerdr=null,herdr,ask,record,mixedProtocol}){
 const no=code=>({ok:false,code,reason:paneSendReasons[code]});
 if(!enabled||!ledgerReady)return no('disabled');
 if(!state?.structureTrusted||record?.error||record?.ambiguous||ask.error)return no('record_error');
 if(taskInactive(row,state))return no('task_inactive');
 // Structural identity first; session is checked separately so missing/mismatched sessions fail closed.
 const structural={...herdr,agents:herdr?.agents?.map(a=>({...a,agent_session:null}))};
 if(!leadAgent({row,state,lead,herdr:structural}))return no('lead_missing');
 const agent=herdr.agents.find(a=>a.name===row.id);
 if(typeof agent.agent_session!=='string'||!agent.agent_session.trim()||!isLeadSession(agent.agent_session,lead,leadHerdr))return no('session_unknown');
 if(ask.protocol!==2||!record?.open)return no('not_open');
 if(ask.state!=='waiting')return no('record_error');
 if(record.open.session!==lead)return no('open_stale');
 if(mixedProtocol)return no('mixed_protocol');
 if(ask.rewritten)return no('ask_changed');
 if(ask.stale)return no('not_waiting');
 return {ok:true,agent};
}
export function paneSendView(args){
 const result=paneSendEligibility(args),agent=result.agent;
 const last=args.attempt,resendable=paneResendable(last);
 const round=(last?.round??1)+(resendable?1:0);
 const attempt=last?{state:last.state,moved:last.moved??null,at:last.at,round:last.round??1,
  chose:Object.hasOwn(last,'choice')?last.choice!==null:null,resendable}:null;
 const view={round,attempt,sendable:result.ok,code:result.ok?null:result.code,reason:result.ok?null:result.reason,token:null,paneId:null,workspaceId:null,terminalId:null};
 if(agent)Object.assign(view,{paneId:agent.pane_id,workspaceId:agent.workspace_id,terminalId:agent.terminal_id??null,token:paneSendToken({round,taskId:args.taskId,number:args.ask.number,openId:args.ask.openId,paneId:agent.pane_id,workspaceId:agent.workspace_id,terminalId:agent.terminal_id,session:agent.agent_session})});
 if(attempt&&!resendable){view.sendable=false;view.code=args.attempt.state==='sent'?'already_sent':'send_unknown';view.reason=paneSendReasons[view.code];}
 view.queueable=!resendable&&args.paneQueue!=null;
 const entry=args.paneQueue?.get(`${args.taskId}:${args.ask.number}:${args.ask.openId}`);
 view.queued=entry?{queueId:entry.queueId,token:entry.token,at:entry.at,expiresAt:entry.expiresAt}:null;
 return view;
}
