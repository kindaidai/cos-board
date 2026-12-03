import {isAbsolute,join} from 'node:path';import {homedir} from 'node:os';import {VALID_ID,VALID_WORKSPACE,VALID_PANE,LIMITS} from '../contract.js';import {readGuardedJson} from './answer.js';import {runnerLine,workStepReason,workRunReasons as reasons} from '../answer/work-run.js';
export async function workRunRequest({req,res,access,permissions,answers,herdr,refresh,invalidate,send,log,now,running}){
 const guarded=await readGuardedJson({req,res,access,allowed:permissions.runWork,answers,send,operate:true});if(!guarded)return;const {input}=guarded;
 if(!input||Array.isArray(input)||Object.keys(input).some(k=>!['taskId','ask','openId','step','commandSha256'].includes(k))||typeof input.taskId!=='string'||input.taskId==='cos'||!VALID_ID.test(input.taskId)||!Number.isInteger(input.ask)||input.ask<1||input.ask>9999||typeof input.openId!=='string'||!Number.isInteger(input.step)||input.step<0||input.step>=LIMITS.workCommands||typeof input.commandSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.commandSha256))return send(res,400,{error:'実行の形が不正です'});
 const reject=reason=>send(res,409,{code:'not_runnable',reason,error:reasons[reason]});
 const board=await refresh(),card=[...(board.drafts??[]),...board.columns.flatMap(c=>c.cards)].find(c=>c.kind==='task'&&c.id===input.taskId),ask=card?.asks?.find(a=>a.number===input.ask);
 if(!ask)return send(res,404,{error:'問いが見つかりません'});if(ask.answered)return reject('already_answered');if(ask.form!=='work')return reject('not_work');if(ask.openId!==input.openId)return reject('open_mismatch');
 const view=ask.run;if(!view)return reject('step_missing');if(!view.runnable)return reject(view.code);const step=view.steps.find(s=>s.index===input.step);if(!step)return reject('step_missing');if(step.sha256!==input.commandSha256)return reject('command_changed');if(!step.canRun)return reject(workStepReason(step));
 const ledger=answers.workRuns;if(!ledger)return reject('disabled');if(running.has(input.taskId))return reject('run_busy');
 const lead=card.panes?.find(p=>p.role==='lead'),workspaceId=card.workspace?.id;let cwd=lead?.cwd;if(cwd==='~'||cwd?.startsWith('~/'))cwd=join(homedir(),cwd.slice(2));
 if(typeof workspaceId!=='string'||!VALID_WORKSPACE.test(workspaceId)||typeof cwd!=='string'||!isAbsolute(cwd))return reject('lead_missing');
 running.add(input.taskId);let key=null,paneId=null,outcome='refused',mayHaveRun=false;
 const failed=()=>send(res,502,{code:'herdr_failed',started:false,error:'Herdr が実行を断りました'});
 async function abandon(){if(key)await ledger.notStarted(key);if(paneId)try{await herdr.paneClose(paneId);}catch{/* No command was sent. */}}
 try{
  let claim;try{claim=await ledger.claim({taskId:input.taskId,ask:input.ask,openId:input.openId,step:input.step,attempt:step.attempt+1,command:step.command,commandSha256:step.sha256,workspaceId,cwd,at:new Date(now()).toISOString()});}catch{return send(res,500,{error:'実行の保存先を確認してください'});}
  key=claim.key;if(!claim.created)return reject('run_busy');invalidate();
  const line=runnerLine(ledger.runner,key);if(!line){await abandon();return reject('runner_path');}
  let tab;try{tab=await herdr.tabCreate(workspaceId);}catch{tab={ok:false};}
  if(!tab.ok||tab.workspaceId!==workspaceId||typeof tab.paneId!=='string'||!VALID_PANE.test(tab.paneId)){await abandon();outcome='failed';return failed();}
  paneId=tab.paneId;try{await ledger.setPane(key,paneId);}catch{await abandon();return send(res,500,{error:'実行の保存先を確認してください'});}
  // タブを作る間に問いが取り下げ・書き換え・公開し直しになっていたら、打ち込まずに始まらなかったことにする。読み直しと打ち込みの間の窓は縮めるだけで、消えない。
  let latest;try{latest=await refresh();}catch{await abandon();return send(res,500,{error:'ボードを読み直せません'});}
  const current=[...(latest.drafts??[]),...latest.columns.flatMap(c=>c.cards)].find(c=>c.kind==='task'&&c.id===input.taskId)?.asks?.find(a=>a.number===input.ask),again=current?.run?.steps?.find(s=>s.index===input.step);
  if(!current||current.answered||current.form!=='work'||current.openId!==input.openId||current.rewritten||!current.run?.runnable||again?.sha256!==input.commandSha256){await abandon();outcome='changed';return reject(current?.answered?'already_answered':current&&current.openId!==input.openId?'open_mismatch':'ask_changed');}
  mayHaveRun=true;let result;try{result=await herdr.paneRun(paneId,line);}catch{result={ok:false,sent:null};}
  if(!result.ok){if(result.sent===false){mayHaveRun=false;await abandon();outcome='failed';return failed();}outcome='unknown';return send(res,502,{code:'herdr_unknown',started:null,error:reasons.run_unknown});}
  let started=null;try{if(await ledger.waitStarted(key))started=true;}catch{/* Keep the claim when start could not be read. */}
  outcome=started?'started':'starting';return send(res,200,{started,key,paneId,workspaceId,attempt:step.attempt+1});
 }catch{outcome=mayHaveRun?'unknown':'record_error';return send(res,mayHaveRun?502:500,mayHaveRun?{code:'herdr_unknown',started:null,error:reasons.run_unknown}:{error:'実行の保存先を確認してください'});}
 finally{running.delete(input.taskId);invalidate();log(`${new Date(now()).toISOString()} work-run ${input.taskId} ${input.ask} ${input.step} ${input.commandSha256.slice(0,8)} ${outcome}${access.via==='remote'?' via=remote':''}`);}
}
