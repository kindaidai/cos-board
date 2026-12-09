import {loginPrompt} from '../parse/login-prompt.js';
import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';import {isAbsolute} from 'node:path';import {LIMITS,STATE,PHASE,VALID_ID,VALID_UUID} from '../contract.js';import {leadAgent} from '../judge/lead-agent.js';import {workCommands} from '../parse/work-commands.js';
export const RUNNER_SCRIPT=fileURLToPath(new URL('../../bin/cos-board-run.js',import.meta.url));
export const workRunReasons={disabled:'ボードからの実行は有効になっていません',task_inactive:'このタスクは動いていません',lead_missing:'記録に一致する主担当が居ません',not_open:'主担当が作業を公開していません',record_error:'問いの記録を読めません',open_stale:'公開した主担当の会話が変わりました',ask_changed:'公開後に問いが書き換えられました',not_waiting:'この作業はいま待ちではありません',runner_path:'実行役のパスを安全に打ち込めません',not_work:'この問いは作業ではありません',already_answered:'この作業は答え済みです',open_mismatch:'公開IDが変わりました。開き直してください',step_missing:'そのコマンドはありません',command_changed:'コマンドが変わりました。開き直してください',run_busy:'同じタスクのコマンドが実行中です',already_succeeded:'このコマンドは成功済みです',run_unknown:'実行の状態が分かりません。Mac で確かめてください。ボードからはやり直せません',attempts_exhausted:'実行は5回までです'};
export const commandSha256=command=>createHash('sha256').update(JSON.stringify([1,command])).digest('hex');
export function workKey({taskId,ask,openId,step,attempt}){if(typeof taskId!=='string'||taskId==='cos'||!VALID_ID.test(taskId)||!Number.isInteger(ask)||ask<1||ask>9999||typeof openId!=='string'||!VALID_UUID.test(openId)||!Number.isInteger(step)||step<0||step>=LIMITS.workCommands||!Number.isInteger(attempt)||attempt<1||attempt>LIMITS.runAttempts)throw Error('実行の識別子が不正です');return `${taskId}.${ask}.${openId}.s${step}.a${attempt}`;}
export function parseWorkKey(key){if(typeof key!=='string')return null;const m=/^(.+)\.([1-9]\d{0,3})\.([a-f0-9-]{36})\.s([0-7])\.a([1-5])$/i.exec(key);if(!m)return null;const identity={taskId:m[1],ask:+m[2],openId:m[3],step:+m[4],attempt:+m[5]};try{return workKey(identity)===key?identity:null;}catch{return null;}}
export function runnerLine({node=process.execPath,script=RUNNER_SCRIPT,directory},key){const paths=[node,script,directory];if(paths.some(p=>typeof p!=='string'||!isAbsolute(p)||!/^[A-Za-z0-9_.\/-]+$/.test(p))||!parseWorkKey(key))return null;return [...paths,key].join(' ');}
// シェルの語に分ける。引用符・エスケープの語は印を付け、# から行末のコメントと区切り記号（; & | ( ) ` 改行）で区切りを分ける。
function shellSegments(command){const segments=[[]];let word=null,quote=null,comment=false;const words=()=>word??=({text:'',quoted:false}),end=()=>{if(word){segments.at(-1).push(word);word=null;}};
 for(let i=0;i<command.length;i++){const ch=command[i];
  if(comment){if(ch==='\n'){comment=false;segments.push([]);}continue;}
  if(quote){if(ch===quote)quote=null;else if(ch==='\\'&&quote==='"'&&i+1<command.length)word.text+=command[++i];else word.text+=ch;continue;}
  if(ch==='\\'&&i+1<command.length){words().quoted=true;word.text+=command[++i];continue;}
  if(ch==='"'||ch==="'"){words().quoted=true;quote=ch;continue;}
  if(/\s/.test(ch)){end();if(ch==='\n')segments.push([]);continue;}
  if(/[`;&|()]/.test(ch)){end();segments.push([]);continue;}
  if(ch==='#'&&!word){comment=true;continue;}
  words().text+=ch;}
 end();return segments.filter(s=>s.length);}
const plain=(segment,text)=>segment.some(w=>!w.quoted&&w.text===text);
const word=(w,text)=>w&&!w.quoted&&w.text===text;
// aws のあとに、グローバルオプション（--profile x など）を挟んで sso login が続く区切り。
const awsLogins=command=>shellSegments(command).filter(s=>s.some((w,i)=>word(w,'aws')&&s.slice(i+1).some((v,j)=>word(v,'sso')&&word(s[i+j+2],'login'))));
export const hasAwsLogin=command=>awsLogins(command).length>0;
export function isPhoneAwsLogin(command){const logins=awsLogins(command);return logins.length>0&&logins.every(s=>plain(s,'--use-device-code')&&plain(s,'--no-browser'));}
export function commandCautions(command){const phone=isPhoneAwsLogin(command);return [...(/\b(?:prod|production|prd)\b/i.test(command)?['production']:[]),...(phone?['phone-login']:[]),...(/\b(?:gcloud\s+auth\s+login|gh\s+auth\s+login|az\s+login)\b/.test(command)||!phone&&hasAwsLogin(command)?['mac-browser']:[]),...(/\b(?:pbpaste|pbcopy)\b/.test(command)?['mac-clipboard']:[])];}
export function workRunState(record,now){if(record.corrupt)return 'unknown';if(record.retired)return record.retiredState;if(record.notStarted)return 'ready';if(record.exit)return record.exit.code===0?'succeeded':'failed';if(record.start)return record.alive?'running':'unknown';return Number.isFinite(Date.parse(record.at))&&now-Date.parse(record.at)<=15000?'starting':'unknown';}
export function workRunEligibility(args){const {enabled,ledgerReady,row,state,lead,leadHerdr=null,herdr,ask,record,mixedProtocol,runner}=args;const no=code=>({ok:false,code,reason:workRunReasons[code]});
 if(!enabled||!ledgerReady)return no('disabled');if([STATE.DRAFT,STATE.DONE].includes(row.ledgerStateRaw)||!state?.structureTrusted||state.phase===PHASE.CANCEL)return no('task_inactive');
 const agent=leadAgent({row,state,lead,leadHerdr,herdr});if(!agent)return no('lead_missing');if(ask.protocol!==2||!record?.open)return no('not_open');if(ask.error||record.error||record.ambiguous||mixedProtocol)return no('record_error');if(record.open.session!==lead)return no('open_stale');if(ask.rewritten)return no('ask_changed');if(ask.stale||ask.state!=='waiting')return no('not_waiting');
 let key;try{key=workKey({taskId:row.id,ask:ask.number,openId:ask.openId,step:0,attempt:1});}catch{return no('record_error');}if(!runner||!runnerLine(runner,key))return no('runner_path');return {ok:true,agent};
}
export function workRunView(args){const {ask,records=[],now=Date.now()}=args,commands=workCommands(ask.body);if(ask.form!=='work'||ask.state!=='waiting'||!commands.length)return null;const eligibility=workRunEligibility(args),taskId=args.taskId??args.row.id;
 const taskRecords=records.filter(r=>r.taskId===taskId),busy=taskRecords.some(r=>['starting','running','unknown'].includes(workRunState(r,now)));
 return {runnable:eligibility.ok,code:eligibility.ok?null:eligibility.code,reason:eligibility.ok?null:eligibility.reason,steps:commands.map((command,index)=>{const sha256=commandSha256(command),matches=taskRecords.filter(r=>r.ask===ask.number&&r.openId===ask.openId&&r.step===index),record=matches.sort((a,b)=>b.attempt-a.attempt)[0],state=record?workRunState(record,now):'ready',attempt=record?.attempt??0;
  const cautions=commandCautions(command);
  const canRun=eligibility.ok&&!busy&&attempt<LIMITS.runAttempts&&(!record||record.commandSha256===sha256&&['ready','failed'].includes(state));
  return {index,command,sha256,cautions,login:cautions.includes('phone-login')&&['starting','running'].includes(state)?loginPrompt(record?.tail):null,state,canRun,attempt,exitCode:record?.exit?.code??null,signal:record?.exit?.signal??null,startedAt:record?.start?.at??null,finishedAt:record?.exit?.at??null,paneId:record?.paneId??null,tail:record?.tail??null,masked:record?.masked??0};})};
}
export function workStepReason(step){return step.state==='succeeded'?'already_succeeded':step.state==='unknown'?'run_unknown':['starting','running'].includes(step.state)?'run_busy':step.attempt>=LIMITS.runAttempts?'attempts_exhausted':'run_busy';}
