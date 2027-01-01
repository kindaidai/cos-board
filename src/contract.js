/** @typedef {{entries:()=>Map<string,string>,save:(keys:Map<string,string>)=>Promise<void>}} NotifiedStore */
import {prFromUrl} from './parse/pr.js';
import {VALID_TICKET_KEY,validTicketBase} from './parse/ticket.js';
export const CHECK=Object.freeze({relayOpenMs:900000,requestUnsentMs:1800000,watchDeadMs:300000,slackWatchStaleMs:300000,checkGapMs:180000,cleanupUnsentMs:600000,ledgerNotDoneMs:120000,stalledMs:1800000,waitIdleMs:3600000,waitLeaseMaxMs:86400000,waitLeaseGraceMs:900000,waitOverdueMs:86400000,waitPeerMs:86400000,prFactsTtlMs:600000,prFactsMaxAgeMs:6*3600000,prFactsRetentionMs:7*86400000,prFactsTimeoutMs:5000,ackNotAppliedMs:900000,slackUnreportedMs:120000,slackUnroutedMs:300000,slackOpenMs:900000,slackOpenSelfMs:86400000,slackOpenMaxAgeMs:1209600000,slackWindowMs:86400000,batchPendingMs:600000,bandLines:6,extrasCacheMs:10000});
export const CHECK_KINDS=Object.freeze(['check-error','watch-dead','slack-watch-stale','check-gap','unreadable','batch-pending','id-reused','need-user-no-ask','cleanup-unsent','ledger-not-done','done-reopened','request-unsent','workspace-missing','lead-missing','stalled','wait-idle','wait-unasked','wait-overdue','wait-peer','inbox-pending','relay-open','ack-not-applied','slack-unreported','slack-unrouted','slack-open']);
export const SLACK_WATCH_TASK_ID='slack-mention-watch';
export const SLACK_TRIAGE=Object.freeze(['slack','triage.jsonl']);
/** @typedef {{kind:'ask',ask:number,openId:string,url:string,at:string}|{kind:'no-reply',at:string,reason:string}|{kind:'replied',at:string}} SlackTriageMark */
/** @typedef {{since:string|null,marks:Map<string,SlackTriageMark>}} SlackTriage */
export const SLACK_HEARTBEAT=Object.freeze(['tasks',SLACK_WATCH_TASK_ID,'watch','last_checked.txt']);
/** @typedef {{kind:'check-error'|'watch-dead'|'slack-watch-stale'|'check-gap'|'unreadable'|'batch-pending'|'id-reused'|'need-user-no-ask'|'cleanup-unsent'|'ledger-not-done'|'done-reopened'|'request-unsent'|'workspace-missing'|'lead-missing'|'stalled'|'wait-idle'|'wait-unasked'|'wait-overdue'|'wait-peer'|'inbox-pending'|'relay-open'|'ack-not-applied'|'slack-unreported'|'slack-unrouted'|'slack-open',id:string,message:string}} CheckRow */
/** @template T @typedef {({ok:true}&T)|{ok:false,reason:string}} CheckExtra */
/** @typedef {{key:string,name:string,title:string,kind:string}} InboxItem */
/** @typedef {{relays?:CheckExtra<{items:RelayItem[],unreadable:string[]}>,inbox?:CheckExtra<{items:InboxItem[],unreadable:boolean}>,watch:CheckExtra<{pid:number|null,alive:boolean,startedAt:string|null}>,events:CheckExtra<{used:boolean,latestEmittedAt?:string|null,batches:{id:string,emittedAt:string,keys:string[]}[],seen:Map<string,number>}>,slackWatch:CheckExtra<{enabled:boolean,at:string|null}>,lastCheck:CheckExtra<{at:string|null}>,slackTriage?:CheckExtra<SlackTriage>,slackHistory?:CheckExtra<{records:Map<string,CheckSlackRecord>}>,archive:CheckExtra<{ids:string[],movedAt?:Record<string,string>,slackIds?:string[],slackRoutes?:{id:string,task:string,request:number|null,at:string|null}[],slackUnreadable?:string[]}>}} CheckExtras */
/** @typedef {{state:'open'|'merged'|'closed',mine:boolean}} PrFact */
/** @typedef {{id:string,requests:{number:number,delivery:string}[],draft:boolean,done:boolean,prUrls:string[],unresolvedPr:boolean,cancel:boolean,resident:boolean,rule:string,workspace:string,workspacePresent:boolean|null,leadPane:string|null,leadMissing:boolean,stateTrusted:boolean,reportsReadable:boolean,reopenedRequest:number|null,ledgerUpdatedAt:string|null,currentRequest:number|null,currentReport:Report|null,latestReport:Report|null,reports:Report[],asks:Ask[],askFiles?:{number:number,readable:boolean}[],records:CheckAnswerRecord[]&{errors?:string[]},reportText:string|null,stateText:string|null,briefText:string|null}} CheckTask */
/** @typedef {{number:number,open?:{openId:string}|null,answer?:{withdrawn:boolean,at?:string,choice?:number|null,choiceText?:string,note?:string,auto?:object}|null,ack?:{at:string}|null,applied?:object|null,error?:string|null,ambiguous?:boolean}} CheckAnswerRecord */
/** @typedef {{id:string,postedAt:string,postedUntil:string|null,needs:'me'|'group'|'other'|'fyi'|'unknown'|null,replied:boolean,reacted:boolean,related:string[]|null,url:string}} CheckSlackRecord */
/** @typedef {{source:{kind:'list',records:CheckSlackRecord[],errors?:object[],fileProblems?:object[]}|{kind:'missing'}|{kind:'error',reason:string}|null,seen:Map<string,string>}} CheckSlack */
/** @typedef {{now:Date|number,prFacts?:Map<string,PrFact>|null,limits?:Partial<typeof CHECK>,ledger:{value:{rows:{id:string}[]}|null,errors:object[]},herdr:{ok:boolean,warnings?:string[],workspacesPartial?:boolean,agentsPartial?:boolean},tasks:CheckTask[],cosRecords:CheckAnswerRecord[],cosBrokenAsks?:number[],slack:CheckSlack|null,extras:CheckExtras}} CheckInput */
export const COS_TASK_ID = 'cos';
export const STATE = Object.freeze({ DRAFT: '下書き', WORKING: '作業中', USER: 'あなた待ち', EXTERNAL: '外部待ち', DONE: '完了', LOST: '迷子' });
export const STATUS = Object.freeze({ IDLE: 'idle', WORKING: 'working', BLOCKED: 'blocked', DONE: 'done', UNKNOWN: 'unknown' });
export const REPORT = Object.freeze({ WORKING: 'working', USER: 'need-user', EXTERNAL: 'need-external', DONE: 'done', NOTE: 'note' });
export const DELIVERY = Object.freeze({ UNSENT: '未送信', SENDING: '送信中', SENT: '送信済み', RECEIVED: '受領済み', CANCELED: '取り消し' });
export const PHASE = Object.freeze({ RESERVED: '予約', WORKSPACE: 'workspace 作成済み', STARTED: '主担当起動済み', RUNNING: '稼働', CANCEL: '中止予定' });
export const COLUMN = Object.freeze({ DRAFTS: 'drafts', USER: 'your-turn', WORKING: 'working', EXTERNAL: 'external', RESIDENT: 'resident', DONE: 'done', LOST: 'lost', UNLISTED: 'unlisted' });
export const COLUMNS = Object.freeze([
  [COLUMN.USER, 'あなたの番'], [COLUMN.WORKING, STATE.WORKING], [COLUMN.EXTERNAL, STATE.EXTERNAL], [COLUMN.RESIDENT, '常駐'],
  [COLUMN.DONE, STATE.DONE], [COLUMN.LOST, STATE.LOST], [COLUMN.UNLISTED, '台帳に無いセッション'],
].map(Object.freeze));
export const STATE_COLUMN = Object.freeze({ [STATE.DRAFT]: COLUMN.DRAFTS, [STATE.WORKING]: COLUMN.WORKING, [STATE.USER]: COLUMN.USER, [STATE.EXTERNAL]: COLUMN.EXTERNAL, [STATE.DONE]: COLUMN.DONE, [STATE.LOST]: COLUMN.LOST });
export const CLEANUP_REQUEST_PREFIX = '閉じる前の片付け';
export const VALID_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,22}$/;
export const VALID_WORKSPACE = /^[A-Za-z0-9]+$/;
export const VALID_PANE = /^[A-Za-z0-9]+:p[A-Za-z0-9]+$/;
export const TURN = Object.freeze({ASK:'ask', PERMISSION:'permission', MERGE:'merge', MANUAL:'manual'});
export const CATEGORY = Object.freeze({PERMISSION:'permission', MERGE:'merge', SLACK:'slack', EMAIL:'email', DECISION:'decision', WORK:'work'});
export const VALID_ASK_FILE = /^\d{1,4}\.md$/;
/** @typedef {{urls:string[],auto:boolean,merged:boolean,blocked:{code:string,reason:string}|null}} Merge */
export const LIMITS = Object.freeze({slackNameIds:100, slackNameChars:80, mediaBytes:8388608, mergeTargets:10, paneQueueTtlMs:86400000, paneClaimGraceMs:30000, paneQueueRetryMs:60000, timelineHoursDefault:12, timelineHoursMax:72, timelineEvents:40, timelineMarks:1000, timelineTextChars:1000, permissionSends:200, workCommands:8, commandChars:1000, runTailLines:30, runTailReads:4, runAttempts:5, slackTriageBytes:1048576, slackFeedFiles:14, slackHistoryFiles:90, slackFeedBytes:1048576, slackLineBytes:8192, slackItems:50, slackProblems:5, slackSeen:2000, askFiles:30, askBytes:65536, briefBytes:1048576, promptReads:8, promptLines:40, lineChars:300, summaryChars:200, titleChars:120, questionChars:300});
/** @typedef {{merge?:Merge,form:'question'|'work',paneOnly:boolean,needsMac:boolean,file:string,number:number,answered:boolean,stale:boolean,subject:string|null,title:string,question:string,options:string[],request:number|null,since:string|null,body:string|null,error:string|null,protocol:1|2,state:'waiting'|'answered'|'acked'|'applied'|'withdrawn'|'legacy-answered'|'error',openId:string|null,deadline:string|null,rewritten:boolean,choices:{id:number,text:string,recommended:boolean}[],answer:{auto?:{reason:'pr-merged',urls:string[]},answerId:string,by:string,at:string,choice:number|null,choiceText:string,note:string,withdrawn:boolean}|null,canAnswer:boolean,answerBlocked:{code:string,reason:string}|null}} Ask */
/** @typedef {{ok:true,question:string,context:string[],options:string[],text:string}|{ok:false,reason:string}} Prompt */
/** @typedef {'ask'|'permission'|'merge'|'manual'} TurnKind */
/** @typedef {'permission'|'merge'|'slack'|'email'|'decision'|'work'} TurnCategory */
/** @typedef {{readable:true,mayWrap:boolean,tool:string,origin:string|null,description:string[],command:string[],notice:string[],question:string,options:{number:number,text:string,kind:'once'|'widen'|'deny'}[]}|{readable:false,reason:string,lines:string[]}} Permission */
/** @typedef {{merge?:Merge,form:'question'|'work'|null,paneOnly:boolean,needsMac:boolean,leadPaneId:string|null,permission:Permission|null,permissionSeq?:number|null,key:string,ticket:Ticket|null,prs:PullRequest[],label:string|null,deadline:string|null,canAnswer:boolean,openId:string|null,answerBlocked:string|null,kind:TurnKind,category:TurnCategory,taskId:string|null,title:string,subject:string,summary:string,question:string,options:string[],workspace:{id:string,number:number|null}|null,paneId:string|null,askFile:string|null,canFocus:boolean,direct:boolean,since:string|null,sinceSource:'file'|'report'|'ledger'|'observed'|null}} Turn */
export const ROLE = Object.freeze({LEAD:'lead', SIBLING:'sibling', OTHER:'other'});
export const SYNC_SECTION_SHA256 = 'c3a7def178fd5333a328127bc9f95006be3354143b67c76efe66109ea3856dfa';
/** @typedef {{ok:true}|{ok:false,kind:'changed',section:'1. 同期する'}|{ok:false,kind:'unreadable',reason:'ファイルが無い'|'通常のファイルでない'|'節が無い'|'読み取りエラー'}} SkillMonitorResult */
/** @param {SkillMonitorResult} result @returns {string|null} */
export function skillWarning(result) {
  if (!result || result.ok) return null;
  if (result.kind === 'changed') return 'CoS の判定表が変わりました（SKILL.md の『1. 同期する』）。cos-board の判定を突き合わせてください';
  const reason = ['ファイルが無い', '通常のファイルでない', '節が無い', '読み取りエラー'].includes(result.reason) ? result.reason : '読み取りエラー';
  return `CoS のスキルを読めません（${reason}）`;
}

/** @typedef {'下書き'|'作業中'|'あなた待ち'|'外部待ち'|'完了'|'迷子'} LedgerState */
/** @typedef {'your-turn'|'working'|'external'|'resident'|'done'|'lost'|'unlisted'} ColumnKey */
/** @typedef {{seq:number, at:string, request:number, state:'working'|'need-user'|'need-external'|'done'|'note', pane:string, text:string}} Report */
/** @typedef {'claude'|'you'|'external'|'done'} TimelineState */
/** @typedef {{from:string,to:string,state:TimelineState}} TimelineSegment */
/** @typedef {{at:string,kind:'report'|'note'|'done'}} TimelineMark */
/** @typedef {{at:string,request:number,state:'working'|'need-user'|'need-external'|'done'|'note',text:string}} TimelineEvent */
/** @typedef {{id:string,reports:'ok'|'none'|'unreadable',segments:TimelineSegment[],marks:TimelineMark[],events:TimelineEvent[],unreadable:number,asksPartial:boolean}} TaskTimeline */
/** @typedef {{generatedAt:string,windowStart:string,hours:number,tasks:TaskTimeline[]}} Timeline */
/** @typedef {'lead'|'sibling'|'other'} PaneRole */
/** @typedef {{permission?:Permission|null,permissionSeq?:number|null,paneId:string, name:string|null, role:PaneRole, repo:string, agent:string, status:'idle'|'working'|'blocked'|'done'|'unknown', cwd:string, title:string,prompt:Prompt|null,blockedSince:string|null}} Pane */
/** @typedef {{workspaceId:string, paneId?:string}} FocusTarget */
/** @typedef {{key:string,url:string}} Ticket */
/** @typedef {{label:string,url:string}} PullRequest */
/** @typedef {{state:'open'|'merged'|'closed',draft:boolean,coderabbit:'reviewed'|'none'|'unknown',copilot:'reviewed'|'requested'|'none'|'unknown',ci:'success'|'pending'|'failure'|'none',conflict:'clean'|'conflicting'|'unknown',botThreads:number,humanThreads:number,threadsTruncated:boolean}} PrStatus */
/** @typedef {'draft'|'conflict'|'conflict-unknown'|'ci-failure'|'ci-pending'|'bot-threads'|'threads-unknown'} PrBlocker */
/** @typedef {{url:string,read:'ok'|'stale'|'loading'|'error'|'off',readReason:string|null,checkedAt:string|null,github:PrStatus|null,settled:boolean,stage:'unknown'|'review'|'settle'|'blocked'|'mergeable'|'merged'|'closed',blockers:PrBlocker[]}} PrStage */
/** @param {PrStatus|null} github @param {boolean} settled @returns {{stage:PrStage['stage'],blockers:PrBlocker[]}} */
export function prStageOf(github,settled) {
  if(!github)return {stage:'unknown',blockers:[]};
  if(github.state!=='open')return {stage:github.state,blockers:[]};
  const blockers=[];
  if(github.draft)blockers.push('draft');
  if(github.conflict==='conflicting')blockers.push('conflict');
  if(github.conflict==='unknown')blockers.push('conflict-unknown');
  if(github.ci==='failure')blockers.push('ci-failure');
  if(github.ci==='pending')blockers.push('ci-pending');
  if(github.botThreads>0)blockers.push('bot-threads');
  if(github.threadsTruncated)blockers.push('threads-unknown');
  const stage=settled?(blockers.length?'blocked':'mergeable'):(github.coderabbit==='none'||github.copilot==='requested'?'review':'settle');
  return {stage,blockers};
}
/** @typedef {{slack:{open:number,reference:number,handled:number}|null,kind:'task', ticket:Ticket|null, waiter:{alive:boolean},leadWorking:boolean, currentRequest:number|null, diagnostics:string[], id:string, title:string, area:string, type:string, repos:string[], prs:PullRequest[], nextAction:string, state:LedgerState|null, ledgerState:LedgerState|null, ledgerStateRaw:string, basis:'herdr'|'report'|'ledger'|'ask', rule:string, reason:string, needsCheck:string|null, badges:string[], latestReport:Report|null, latestNote:Report|null, updatedAt:string|null, updatedSource:'ledger'|'report'|null, ledgerUpdatedRaw:string, workspace:{id:string,number:number|null,present:boolean|null}|null, canFocus:boolean, canClose:boolean, panes:Pane[],asks:Ask[],askError:string|null}} TaskCard */
/** @typedef {{kind:'session', workspace:{id:string,number:number|null,label:string}, isCos:boolean, blocked:boolean, panes:Pane[]}} SessionCard */
/** @typedef {{key:ColumnKey,title:string,available:boolean,cards:(TaskCard|SessionCard)[]}} Column */
/** @typedef {{asks:Ask[],error:string|null,needsCheck:string|null,waiter:{alive:boolean}}} CosAsks */
/** @typedef {{slackNames?:Record<string,string>,checks?:CheckRow[],slack:SlackFeed|null,slackIntake:SlackIntake|null,prStages:PrStage[],cosAsks:CosAsks,generatedAt:string,refreshSeconds:1,turns:Turn[],cos:{status:'idle'|'working'|'blocked'|'done'|'unknown',workspaceId:string,paneId:string,number:number|null}|null,ledger:({ok:true,lastSync:string|null,limit:number|null,activeCount:number}|{ok:false,reason:string}),herdr:({ok:true,agentsPartial?:boolean,workspacesPartial?:boolean}|{ok:false,reason:string}),alerts:{level:'error'|'warn',message:string}[],drafts:TaskCard[],columns:Column[]}} Board */

const nullable = (check) => (v, p, errors) => v === null || check(v, p, errors);
const scalar = (test, label) => (v, p, errors) => test(v) || (errors.push(`${p}: ${label}`), false);
const string = scalar(v => typeof v === 'string', '文字列が必要');
const boolean = scalar(v => typeof v === 'boolean', '真偽値が必要');
const integer = scalar(v => Number.isSafeInteger(v) && v >= 0, '非負の整数が必要');
const enumeration = values => scalar(v => values.includes(v), `値は ${values.join(', ')} のいずれか`);
const array = check => (v, p, errors) => {
  if (!Array.isArray(v)) { errors.push(`${p}: 配列が必要`); return false; }
  v.forEach((item, i) => check(item, `${p}[${i}]`, errors));
  return true;
};
const object = fields => (v, p, errors) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) { errors.push(`${p}: オブジェクトが必要`); return false; }
  for (const [key, check] of Object.entries(fields)) check(v[key], `${p}.${key}`, errors);
  return true;
};
const timestamp = scalar(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === (v.length === 20 ? v.replace('Z', '.000Z') : v), '実在する UTC の日時が必要');
const report = object({seq: integer, at: timestamp, request: integer, state: enumeration(Object.values(REPORT)), pane: string, text: string});
/** @typedef {{sendable:boolean,code:string|null,reason:string|null,token:string|null,attempt:{number:number,at:string,left:boolean|null}|null}} PermissionSend */
const sha256=scalar(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),'SHA-256 が不正');
const permissionSendShape=object({sendable:boolean,code:nullable(enumeration(['disabled','unreadable','seq_unknown','already_sent'])),reason:nullable(string),token:nullable(sha256),attempt:nullable(object({number:scalar(v=>Number.isInteger(v)&&v>=1&&v<=9,'番号が不正'),at:timestamp,left:nullable(boolean)}))});
const permissionSend=(v,p,e)=>{permissionSendShape(v,p,e);if(v?.sendable&&(!v.token||v.attempt||v.code!==null))e.push(p+': 送信可否が不整合');};
const paneShape = object({paneId: string, name: nullable(string), role: enumeration(Object.values(ROLE)), repo: string, agent: string, status: enumeration(Object.values(STATUS)), cwd: string, title: string, prompt: nullable((v,p,e) => { if (object({ok:boolean})(v,p,e)) (v.ok ? object({question:string,context:array(string),options:array(string),text:string}) : object({reason:string}))(v,p,e); }), blockedSince: nullable(timestamp)});
const pane = (v,p,e) => { paneShape(v,p,e); if(v?.permissionSend!==undefined){permissionSend(v.permissionSend,p+'.permissionSend',e);if(!v.permission?.readable)e.push(p+': 読めない確認の送信');} if(v?.permission!==undefined)permission(v.permission,p+'.permission',e); if(v?.permissionSeq!==undefined)nullable(integer)(v.permissionSeq,p+'.permissionSeq',e); if (v && (v.status === STATUS.BLOCKED ? v.prompt == null : v.prompt !== null || v.blockedSince !== null)) e.push(p + ': blocked と確認画面が一致しません'); };
const choiceShape=object({id:integer,text:string,recommended:boolean});
const validTargets=urls=>Array.isArray(urls)&&urls.length<=LIMITS.mergeTargets&&urls.every(url=>prFromUrl(url));
export function validAuto({auto,by,choice}){
  return auto===undefined||Boolean(by==='board'&&choice===1&&ANSWER.auto.includes(auto?.reason)&&validTargets(auto.urls)&&auto.urls.length);
}
const mergeShape=object({urls:scalar(validTargets,'対象の PR が不正'),auto:boolean,merged:boolean,blocked:nullable(object({code:string,reason:string}))});
function checkActions(v,p,e,waiting){
  if(!v)return;
  const {merge}=v;
  if(merge!==undefined){
    mergeShape(merge,p+'.merge',e);
    if(!waiting||merge?.auto!==(merge?.blocked===null)||merge?.merged&&!merge.urls?.length)e.push(p+': 自動の判定が不整合');
  }
}
const answerFields=object({answerId:string,by:enumeration(['board','cos','pane','lead']),at:timestamp,choice:nullable(integer),choiceText:string,note:string,withdrawn:boolean});
const answerShape=(v,p,e)=>{if(answerFields(v,p,e)&&!validAuto(v))e.push(p+': 自動の答えが不正');};
const paneRound=scalar(v=>Number.isInteger(v)&&v>=1&&v<=9999,'送信回が不正');
// 続けて送れるのは、選択肢なしで確かに届いた文の次の 1 通だけ。予約はできない。
const paneResendValid=v=>!v?.attempt?.resendable||v.attempt.state==='sent'&&v.attempt.moved===true&&v.attempt.chose===false&&v.round===v.attempt.round+1&&v.queueable===false;
/** @typedef {{round:number,queueable:boolean,queued:{queueId:string,token:string,at:string,expiresAt:string}|null,sendable:boolean,code:string|null,reason:string|null,token:string|null,paneId:string|null,workspaceId:string|null,terminalId:string|null,attempt:{round:number,chose:boolean|null,resendable:boolean,state:'sent'|'unknown',moved:boolean|null,at:string}|null}} PaneSend */
const paneSendShape=object({round:paneRound,queueable:boolean,queued:nullable(object({queueId:scalar(v=>typeof v==='string'&&VALID_UUID.test(v),'予約 ID が不正'),token:scalar(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),'予約 token が不正'),at:timestamp,expiresAt:timestamp})),sendable:boolean,code:nullable(string),reason:nullable(string),token:nullable(scalar(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),'送信 token が不正')),paneId:nullable(string),workspaceId:nullable(string),terminalId:nullable(string),attempt:nullable(object({round:paneRound,chose:nullable(boolean),resendable:boolean,state:enumeration(['sent','unknown']),moved:nullable(boolean),at:timestamp}))});
/** @typedef {{index:number,command:string,sha256:string,login:{url:string,code:string|null}|null,cautions:('production'|'mac-browser'|'mac-clipboard'|'phone-login')[],state:'ready'|'starting'|'running'|'succeeded'|'failed'|'unknown',canRun:boolean,attempt:number,exitCode:number|null,signal:string|null,startedAt:string|null,finishedAt:string|null,paneId:string|null,tail:string[]|null,masked:number}} WorkStep */
/** @typedef {{runnable:boolean,code:string|null,reason:string|null,steps:WorkStep[]}} WorkRun */
const workStepShape=object({login:nullable(object({url:scalar(v=>typeof v==='string'&&/^https:\/\/device\.sso\.[a-z0-9-]+\.amazonaws\.com\/(?:\?user_code=[A-Z0-9]{4}-[A-Z0-9]{4})?$/.test(v),'承認URLが不正'),code:nullable(scalar(v=>typeof v==='string'&&/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(v),'確認コードが不正'))})),index:integer,command:scalar(v=>typeof v==='string'&&v.length>0&&[...v].length<=LIMITS.commandChars,'コマンドは1000字まで'),sha256,cautions:array(enumeration(['production','mac-browser','mac-clipboard','phone-login'])),state:enumeration(['ready','starting','running','succeeded','failed','unknown']),canRun:boolean,attempt:integer,exitCode:nullable(scalar(v=>Number.isInteger(v)&&v>=0&&v<=255,'終了コードが不正')),signal:nullable(string),startedAt:nullable(timestamp),finishedAt:nullable(timestamp),paneId:nullable(string),tail:nullable(array(scalar(v=>typeof v==='string'&&[...v].length<=LIMITS.lineChars,'出力は1行300字まで'))),masked:integer});
const workRunShape=object({runnable:boolean,code:nullable(enumeration(['disabled','task_inactive','lead_missing','not_open','record_error','open_stale','ask_changed','not_waiting','runner_path'])),reason:nullable(string),steps:array(workStepShape)});
const workRun=(v,p,e)=>{workRunShape(v,p,e);if(!v||!Array.isArray(v.steps))return;if(v.steps.length<1||v.steps.length>LIMITS.workCommands)e.push(p+': コマンドは1〜8個');for(const [i,step] of v.steps.entries()){if(!step||typeof step!=='object')continue;if(step.index!==i||step.attempt>LIMITS.runAttempts||step.tail?.length>LIMITS.runTailLines||step.canRun&&(!v.runnable||!['ready','failed'].includes(step.state)||step.attempt>=LIMITS.runAttempts))e.push(p+': 実行状態が不整合');}};
const ask = (v,p,e) => { checkActions(v,p,e,v?.state==='waiting'); if(v?.run!==undefined){workRun(v.run,p+'.run',e);if(v.form!=='work'||v.state!=='waiting')e.push(p+': 作業実行の対象が不正');} if(v?.paneSend!==undefined){paneSendShape(v.paneSend,p+'.paneSend',e);if(!v.paneOnly||v.answered)e.push(p+': paneSend の対象が不正');if(!paneResendValid(v.paneSend))e.push(p+': 続けて送れる条件が不正');if(v.paneSend?.sendable&&(!v.paneSend.token||!v.paneSend.paneId||!v.paneSend.workspaceId||(v.paneSend.attempt&&!v.paneSend.attempt.resendable)))e.push(p+': 送信先が不正');} if(v?.form!==undefined)enumeration(['question','work'])(v.form,p+'.form',e); if(v?.paneOnly!==undefined)boolean(v.paneOnly,p+'.paneOnly',e); object({needsMac:boolean,protocol:enumeration([1,2]),state:enumeration(['waiting','answered','acked','applied','withdrawn','legacy-answered','error']),openId:nullable(string),deadline:nullable(timestamp),rewritten:boolean,choices:array(choiceShape),answer:nullable(answerShape),canAnswer:boolean,answerBlocked:nullable(object({code:string,reason:string})),file:scalar(v=>typeof v==='string' && VALID_ASK_FILE.test(v),'問いの名前が不正'),number:integer,answered:boolean,stale:boolean,subject:nullable(string),title:string,question:string,options:array(string),request:nullable(integer),since:nullable(timestamp),body:nullable(string),error:nullable(string)})(v,p,e); if (v && (v.answered ? v.body !== null || v.error !== null : (typeof v.body === 'string') === (typeof v.error === 'string'))) e.push(p+': 問いの本文とエラーが不整合'); if(v && v.answered !== !['waiting','error'].includes(v.state))e.push(p+': 問いの状態と回答済みが不整合'); };
const ticket = nullable(scalar(v=>Boolean(v&&VALID_TICKET_KEY.test(v.key)&&typeof v.url==='string'&&v.url.endsWith('/'+v.key)&&validTicketBase(v.url.slice(0,-v.key.length))), 'チケットが不正'));
const prs = (v,p,e) => {
  array(scalar(item=>Boolean(item && typeof item.label==='string' && prFromUrl(item.url)?.label===item.label),'PRが不正'))(v,p,e);
  if(Array.isArray(v) && (v.length>5 || new Set(v.map(item=>item?.url)).size!==v.length))e.push(p+': PRは重複なしで5件まで');
};
const prStatus = object({state:enumeration(['open','merged','closed']),draft:boolean,coderabbit:enumeration(['reviewed','none','unknown']),copilot:enumeration(['reviewed','requested','none','unknown']),ci:enumeration(['success','pending','failure','none']),conflict:enumeration(['clean','conflicting','unknown']),botThreads:integer,humanThreads:integer,threadsTruncated:boolean});
const prStageShape=object({url:scalar(v=>Boolean(prFromUrl(v)),'PR URL が不正'),read:enumeration(['ok','stale','loading','error','off']),readReason:nullable(string),checkedAt:nullable(timestamp),github:nullable(prStatus),settled:boolean,stage:enumeration(['unknown','review','settle','blocked','mergeable','merged','closed']),blockers:array(enumeration(['draft','conflict','conflict-unknown','ci-failure','ci-pending','bot-threads','threads-unknown']))});
function validatePrStage(v,p,e) {
  prStageShape(v,p,e);
  if(!v)return;
  const expected=prStageOf(v.github,v.settled);
  if(v.stage!==expected.stage||JSON.stringify(v.blockers)!==JSON.stringify(expected.blockers))e.push(p+': stage と blockers が不整合');
  if((v.github===null)!==(v.checkedAt===null))e.push(p+': checkedAt と github が不整合');
  if(['ok','stale'].includes(v.read)&&(!v.github||v.readReason!==null)||['loading','off'].includes(v.read)&&(v.github!==null||v.readReason!==null)||v.read==='error'&&!(typeof v.readReason==='string'&&v.readReason.trim()))e.push(p+': read と取得結果が不整合');
}
const permission = nullable((v,p,e)=>{
  if(!object({readable:boolean})(v,p,e))return;
  if(v.readable===false) {
    object({reason:string,lines:array(scalar(line=>typeof line==='string'&&[...line].length<=2000,'画面の行は2000字まで'))})(v,p,e);
    if(v.lines?.length>200)e.push(p+': 画面は200行まで');
  } else if(v.readable===true) {
    object({mayWrap:boolean,tool:enumeration(['Bash command']),origin:nullable(string),description:array(string),command:array(string),notice:array(string),question:enumeration(['Do you want to proceed?']),options:array(object({number:integer,text:string,kind:enumeration(['once','widen','deny'])}))})(v,p,e);
    if(!Array.isArray(v.command)||!v.command.length||v.command.length>=200||v.description?.length>3||v.notice?.length>12)e.push(p+': 許可画面の行数が不正');
    const options=v.options;
    if(!Array.isArray(options)||![2,3].includes(options.length)||options.some((o,i)=>!o||o.number!==i+1||o.kind!==(i===0?'once':i===options.length-1?'deny':'widen')||!(o.kind==='once'?o.text==='Yes':o.kind==='deny'?o.text==='No':typeof o.text==='string'&&o.text.startsWith('Yes, '))))e.push(p+': 許可の選択肢が不正');
  }
});
const turn = (v,p,e) => { checkActions(v,p,e,Boolean(v?.askFile)); if(v?.permissionSend!==undefined){permissionSend(v.permissionSend,p+'.permissionSend',e);if(v.kind!==TURN.PERMISSION||!v.permission?.readable)e.push(p+': 許可送信の対象が不正');} if(v?.form!==undefined)nullable(enumeration(['question','work']))(v.form,p+'.form',e); if(v?.paneOnly!==undefined)boolean(v.paneOnly,p+'.paneOnly',e); if(v?.leadPaneId!==undefined)nullable(string)(v.leadPaneId,p+'.leadPaneId',e); object({needsMac:boolean,ticket,prs,deadline:nullable(timestamp),canAnswer:boolean,openId:nullable(string),answerBlocked:nullable(string),key:string,label:nullable(string),kind:enumeration(Object.values(TURN)),category:enumeration(Object.values(CATEGORY)),taskId:nullable(string),title:string,subject:string,summary:string,question:string,options:array(string),workspace:nullable(object({id:string,number:nullable(integer)})),paneId:nullable(string),askFile:nullable(string),canFocus:boolean,direct:boolean,since:nullable(timestamp),sinceSource:nullable(enumeration(['file','report','ledger','observed']))})(v,p,e); if (!v) return;
  if((v.kind===TURN.PERMISSION)!==(v.category===CATEGORY.PERMISSION)||(v.kind===TURN.MERGE&&v.category!==CATEGORY.MERGE))e.push(p+': 種別と種類が不整合');
  if(v.permissionSeq!==undefined)nullable(integer)(v.permissionSeq,p+'.permissionSeq',e); if(v.kind===TURN.PERMISSION || v.permission!==undefined)permission(v.permission,p+'.permission',e); if(v.kind!==TURN.PERMISSION && v.permission!=null)e.push(p+': 許可以外のturnに確認画面があります'); const expected = v.kind === TURN.PERMISSION ? 'pane:'+v.paneId : v.askFile !== null ? 'ask:'+v.taskId+':'+v.askFile : v.key==='report:'+v.taskId?'report:'+v.taskId:'task:'+v.taskId; if ((v.kind === TURN.PERMISSION) !== (typeof v.paneId === 'string') || (v.askFile !== null && (v.kind !== TURN.ASK || !VALID_ASK_FILE.test(v.askFile))) || v.key !== expected) e.push(p+': 種別とキーが不整合'); };
const taskShape = object({ticket,waiter:object({alive:boolean}),leadWorking:boolean,currentRequest: nullable(integer), diagnostics:array(string), kind: enumeration(['task']), id: string, title: string, area: string, type: string, repos: array(string), prs, nextAction: string,
  state: nullable(enumeration(Object.values(STATE))), ledgerState: nullable(enumeration(Object.values(STATE))), ledgerStateRaw: string,
  basis: enumeration(['herdr', 'report', 'ledger', 'ask']), rule: string, reason: string, needsCheck: nullable(string), badges: array(string),
  latestReport: nullable(report), latestNote: nullable(report), updatedAt: nullable(timestamp), updatedSource: nullable(enumeration(['ledger', 'report'])),
  ledgerUpdatedRaw: string, workspace: nullable(object({id: string, number: nullable(integer), present: nullable(boolean)})), canFocus: boolean, canClose: boolean, asks: array(ask), askError: nullable(string), panes: array(pane)});
const task=(v,p,e)=>{
  taskShape(v,p,e);
  if(v?.slack!==undefined&&v.slack!==null){object({open:integer,reference:integer,handled:integer})(v.slack,p+'.slack',e);if(!(v.slack.open+v.slack.reference+v.slack.handled>=1))e.push(p+'.slack: 合計は1件以上');}
};
const sessionPane = (v, p, errors) => { pane(v, p, errors); enumeration([ROLE.OTHER])(v?.role, `${p}.role`, errors); };
const session = object({kind: enumeration(['session']), workspace: object({id: string, number: nullable(integer), label: string}), isCos: boolean, blocked: boolean, panes: array(sessionPane)});
const card = (v, p, errors) => v?.kind === 'session' ? session(v, p, errors) : task(v, p, errors);
const source = extra => (v, p, errors) => {
  if (!object({ok: boolean})(v, p, errors)) return;
  (v.ok ? object(extra) : object({reason: string}))(v, p, errors);
};

/** @typedef {{origin:string,logins:string[],mode:'view'|'answer'|'operate'}} RemoteConfig */
/** @typedef {{via:'local'|'remote',origins:string[]}} RequestAccess */
/** @typedef {{read:boolean,write:boolean,paneSend:boolean,permissionSend:boolean,runWork:boolean,operateMac:boolean,admin:boolean}} RequestCapabilities */
/** @typedef {{version:1,credentialHash:string,createdAt:string,expiresAt:string,origin:string,instance:string}} BrowserRegistration */
/** @typedef {{code:string,expiresAt:string}} PairCode */
/** @typedef {Board & {settings:{answers:'on'|'off',notify:'herdr'|'herdr-silent'|'none',notifyPermission:'on'|'off',via:'local'|'remote'},canWrite:boolean,canPaneSend:boolean,canPermissionSend:boolean,canRunWork:boolean,canOperateMac:boolean}} BoardResponse */
/** @param {unknown} board @returns {string[]} */
export function validateBoard(board) {
  const errors = [];
  object({generatedAt: timestamp, refreshSeconds: enumeration([1]), ledger: source({lastSync: nullable(string), limit: nullable(integer), activeCount: integer}),
    cosAsks: object({asks:array(ask),error:nullable(string),needsCheck:nullable(string),waiter:object({alive:boolean})}),
    herdr: source({}), turns: array(turn), cos: nullable(object({status:enumeration(Object.values(STATUS)),workspaceId:string,paneId:string,number:nullable(integer)})), alerts: array(object({level: enumeration(['error', 'warn']), message: string})), drafts: array(task),
    columns: array(object({key: enumeration(COLUMNS.map(([key]) => key)), title: string, available: boolean, cards: array(card)}))})(board, 'board', errors);
  const names=board?.slackNames;
  if(names!==undefined&&(!names||typeof names!=='object'||Array.isArray(names)||
    Object.keys(names).length>LIMITS.slackNameIds||
    Object.entries(names).some(([id,name])=>!VALID_SLACK_NAME_ID.test(id)||!validSlackName(name)))){
    errors.push('board.slackNames: ID、名前または件数が不正');
  }
  for(const key of ['agentsPartial','workspacesPartial'])if(board?.herdr?.[key]!==undefined)boolean(board.herdr[key],'board.herdr.'+key,errors);
  if (Array.isArray(board?.columns) && (board.columns.length !== COLUMNS.length || board.columns.some((column, i) => column?.key !== COLUMNS[i]?.[0]))) errors.push(`board.columns: ${COLUMNS.length} 列を規定の順で指定`);
  if (Array.isArray(board?.turns) && new Set(board.turns.map(t=>t?.key)).size !== board.turns.length) errors.push('board.turns: キーが重複');
  if(board?.checks!==undefined)array(object({kind:enumeration(CHECK_KINDS),id:string,message:string}))(board.checks,'board.checks',errors);
  if(board?.prStages!==undefined){
    array(validatePrStage)(board.prStages,'board.prStages',errors);
    const cards=[...(board.drafts??[]),...(board.columns??[]).flatMap(c=>c.cards??[])];
    const urls=[...new Set(cards.flatMap(c=>(c.prs??[]).map(p=>p.url)))].sort();
    if(JSON.stringify(board.prStages?.map?.(s=>s?.url))!==JSON.stringify(urls))errors.push('board.prStages: URL の集合または順番が不整合');
  }
  if(board?.slackIntake!=null)errors.push(...validateSlackIntake(board.slackIntake));
  if(board?.slack!==undefined&&board.slack!==null)errors.push(...validateSlackFeed(board.slack));
  if(board&&['settings','canWrite','canPaneSend','canOperateMac'].some(key=>Object.hasOwn(board,key)))
    object({settings:object({answers:enumeration(['on','off']),notify:enumeration(['herdr','herdr-silent','none']),notifyPermission:enumeration(['on','off']),via:enumeration(['local','remote'])}),canWrite:boolean,canPaneSend:boolean,canOperateMac:boolean})(board,'board',errors);
  for(const key of ['canPermissionSend','canRunWork'])if(board?.[key]!==undefined)boolean(board[key],'board.'+key,errors);
  return errors;
}

// 答えの記録の契約。画面用の省略した問いとは分けて扱う。
export const ANSWER = Object.freeze({
  selfActors:['金田一さん','本人','ユーザー','あなた','ご自身'],
  auto:['pr-merged'],
  workOptions:Object.freeze([Object.freeze({id:1,text:'済んだ',recommended:false}),Object.freeze({id:2,text:'できない',recommended:false})]),
  kinds:['open','answer','ack','applied'], by:['board','cos','pane','lead'],
  states:['waiting','answered','acked','applied','withdrawn','legacy-answered','error'],
  limits:Object.freeze({subject:100,note:2000,question:2000,title:200,option:500,minOptions:2,maxOptions:8,bytes:65536}),
});
export const VALID_ASK_NUMBER = /^[1-9]\d{0,3}$/;
export const VALID_RECORD_FILE = /^([1-9]\d{0,3})\.(open|answer|ack|applied)\.json$/;
export const VALID_OPEN_FILE = /^([1-9]\d{0,3})\.open\.json$/;
export const VALID_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isTimestamp = v => typeof v==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===(v.length===20?v.replace('Z','.000Z'):v);
const shortText=(v,max,empty=true)=>typeof v==='string' && (empty || v.trim().length>0) && [...v].length<=max;
const sessionValue=v=>v===null || typeof v==='string';
const natural=v=>Number.isSafeInteger(v)&&v>=0;
export const RELAY=Object.freeze({textChars:500,noteChars:200,targets:5,bytes:65536,kinds:['relay','text'],results:['done','dropped']});
export const VALID_RELAY_FILE=/^(.+)\.([1-9]\d{0,5})\.json$/;
export const VALID_RELAY_CLOSED_FILE=/^(.+)\.([1-9]\d{0,5})\.closed(?:-([2-9]))?\.json$/;
/** @typedef {{version:1,task:string,number:number,kind:'relay'|'text',to:string[],hints:string[],request:number,seq:number|null,state:string|null,text:string,at:string,session:string|null}} RelayItem */
const relayId=id=>typeof id==='string'&&VALID_ID.test(id);
const requestNumber=n=>Number.isInteger(n)&&VALID_ASK_NUMBER.test(String(n));
export function validateRelay(v,kind){
 if(!v||v.version!==1||!relayId(v.task)||!sessionValue(v.session)||!isTimestamp(v.at)||
    !Number.isInteger(v.number)||v.number<1||v.number>999999)return false;
 if(kind==='closed'){
  if(!RELAY.results.includes(v.result)||!shortText(v.note,RELAY.noteChars)||!Array.isArray(v.delivered)||
     !v.delivered.every(d=>relayId(d?.to)&&requestNumber(d.request)))return false;
  return v.result==='dropped'?v.delivered.length===0&&!!v.note.trim():v.delivered.length>0||!!v.note.trim();
 }
 if(kind!=='open'||!RELAY.kinds.includes(v.kind)||!requestNumber(v.request)||
    !shortText(v.text,RELAY.textChars,false)||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(v.text)||
    !Array.isArray(v.to)||!Array.isArray(v.hints)||!v.hints.every(relayId))return false;
 if(v.kind==='text')return !v.to.length&&natural(v.seq)&&v.seq>0&&Object.values(REPORT).includes(v.state);
 return v.seq===null&&v.state===null&&!v.hints.length&&v.to.length>0&&v.to.length<=RELAY.targets&&
   v.to.every(id=>relayId(id)&&id!==v.task);
}
export const validChoices=v=>Array.isArray(v)&&v.length>=2&&v.length<=8&&v.every((o,i)=>o && o.id===i+1 && shortText(o.text,500,false) && typeof o.recommended==='boolean');
export function validateAnswerRecord(v,kind) {
  if (!v || v.version!==1 || !VALID_ID.test(v.task) || !sessionValue(v.session) || !isTimestamp(v.at)) return false;
  if (kind==='wait') return VALID_UUID.test(v.owner) && Number.isSafeInteger(v.pid) && v.pid>0 && isTimestamp(v.startedAt);
  if(v.kind!==kind || !ANSWER.kinds.includes(kind) || !VALID_ASK_NUMBER.test(String(v.ask)) || typeof v.ask!=='number' || !VALID_UUID.test(v.openId))return false;
  if(kind==='open')return (v.form===undefined||['question','work'].includes(v.form)) && (v.paneOnly===undefined||typeof v.paneOnly==='boolean') && (v.form!=='work'||Array.isArray(v.options)&&v.options.length===ANSWER.workOptions.length&&v.options.every((o,i)=>o?.id===ANSWER.workOptions[i].id&&o.text===ANSWER.workOptions[i].text&&o.recommended===false)) && /^[a-f0-9]{64}$/.test(v.askSha256) && (v.request===null||natural(v.request)) && shortText(v.title,200,false) && shortText(v.question,2000,false) && validChoices(v.options) && (v.deadline===null||isTimestamp(v.deadline));
  if(!VALID_UUID.test(v.answerId))return false;
  if(kind==='answer')return validAuto(v) && ANSWER.by.includes(v.by) && (v.choice===null || Number.isInteger(v.choice)&&v.choice>=1&&v.choice<=8) && shortText(v.choiceText,500) && shortText(v.note,2000) && typeof v.withdrawn==='boolean' && (!v.withdrawn || v.choice===null);
  if(kind==='applied')return typeof v.abandoned==='boolean' && shortText(v.reason,2000) && (v.abandoned ? v.reason.trim().length>0 : v.reason==='');
  return true;
}

export const VALID_SLACK_NAME_ID=/^[UWSCG][A-Z0-9]{1,20}$/;
export function validSlackName(v){
  return typeof v==='string'&&v.trim().length>0&&[...v].length<=LIMITS.slackNameChars&&
    !/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u.test(v);
}
export const VALID_SLACK_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
export function validSlackUrl(value){
  if(typeof value!=='string'||[...value].length>500||/[\s\u0000-\u001f\u007f-\u009f]/u.test(value))return false;
  const match=/^https:\/\/((?:[a-z0-9-]+\.)+slack\.com)\//.exec(value);if(!match)return false;
  try{const url=new URL(value);return url.hostname===match[1]&&!url.username&&!url.password&&!url.port;}catch{return false;}
}
/** @typedef {{id:string,to:'me'|'group'|'me-and-group'|'thread',group:string|null,from:string|null,channel:string,thread:string|null,external:boolean,postedAt:string,postedUntil:string|null,count:number,needs:'me'|'group'|'other'|'fyi'|'unknown'|null,needsReason:string|null,reference:boolean,assessment:string|null,summary:string|null,related:{id:string,title:string|null}[]|null,url:string,replied:boolean,reacted:boolean,seen:boolean,handled:boolean,updatedAt:string}} SlackItem */
/** @typedef {{ok:true,items:SlackItem[],omitted:number,problems:string[],problemCount:number,canMark:boolean,markBlocked:'answers-off'|'state-dir'|null}|{ok:false,reason:string}} SlackFeed */
const slackText=max=>scalar(v=>typeof v==='string'&&[...v].length<=max&&!/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(v),'文字列の長さまたは制御文字が不正');
const slackId=scalar(v=>typeof v==='string'&&VALID_SLACK_ID.test(v),'Slack id が不正');
const relatedId=scalar(v=>typeof v==='string'&&VALID_ID.test(v),'タスク id が不正');
const slackShape=object({id:slackId,to:enumeration(['me','group','me-and-group','thread']),group:nullable(slackText(80)),from:nullable(slackText(120)),channel:slackText(80),thread:nullable(slackText(120)),external:boolean,postedAt:timestamp,postedUntil:nullable(timestamp),count:scalar(v=>Number.isInteger(v)&&v>=1&&v<=999,'count は1〜999'),needs:nullable(enumeration(['me','group','other','fyi','unknown'])),needsReason:nullable(slackText(200)),assessment:nullable(slackText(200)),summary:nullable(slackText(1000)),url:scalar(validSlackUrl,'Slack URL が不正'),replied:boolean,reacted:boolean,updatedAt:timestamp});
// 記録と公開する件で共通の検査。related だけは記録では ID、公開時は題を含む。
export function validateSlackRecord(value,{publicItem=false}={}){
  const errors=[];if(!slackShape(value,'slack.item',errors))return errors;
  const v=value;nullable(array(publicItem?object({id:relatedId,title:nullable(string)}):relatedId))(v.related,'slack.item.related',errors);
  if(Array.isArray(v.related)&&v.related.length>5)errors.push('related: 5 件まで');
  if(['group','me-and-group'].includes(v.to)?typeof v.group!=='string'||!v.group.trim():v.group!==null)errors.push('group: to と不整合');
  // 社外共有の件も本文で見立てる（2026-12-04 ユーザー指定。本文を読まずに URL だけ出して依頼を取りこぼした）
  if(isTimestamp(v.postedUntil)&&isTimestamp(v.postedAt)&&Date.parse(v.postedUntil)<Date.parse(v.postedAt))errors.push('postedUntil: postedAt より前');
  if(publicItem){boolean(v.seen,'slack.item.seen',errors);boolean(v.handled,'slack.item.handled',errors);boolean(v.reference,'slack.item.reference',errors);if(v.reference!==(!v.handled&&(v.needs==='other'||v.needs==='fyi')))errors.push('reference: needs・handled と不整合');if(v.handled!==(v.replied||v.reacted||v.seen))errors.push('handled: 状態と不整合');}
  return errors;
}
/** @param {unknown} value @returns {string[]} */
export function validateSlackFeed(value){
  const errors=[];if(!object({ok:boolean})(value,'slack',errors))return errors;
  if(value.ok===false){object({reason:string})(value,'slack',errors);return errors;}
  object({items:array((v,p,e)=>e.push(...validateSlackRecord(v,{publicItem:true}))),omitted:integer,problems:array(string),problemCount:integer,canMark:boolean,markBlocked:nullable(enumeration(['answers-off','state-dir']))})(value,'slack',errors);
  if(Array.isArray(value.items)){
    if(value.items.length>LIMITS.slackItems||new Set(value.items.map(i=>i?.id)).size!==value.items.length)errors.push('slack.items: 上限または重複');
    let previous=0;for(const item of value.items){const rank=item?.handled?2:item?.reference?1:0;if(rank<previous)errors.push('slack.items: 未対応・参考・済みの順');previous=rank;}
  }
  if(value.problems?.length>LIMITS.slackProblems||value.problems?.length>value.problemCount)errors.push('slack.problems: 上限または件数が不整合');
  if(value.canMark!==(value.markBlocked===null))errors.push('slack.canMark: markBlocked と不整合');return errors;
}

/** @typedef {{code:number,stdout:string,stderr:string}} ReportResult */
/** @typedef {{id:string,request:string,state:string,text:string}} ReportInput */
/** @typedef {{cosRoot:string,herdrPath:string,json:boolean}} TurnsOptions */
/** @typedef {{code:0|1|2,stdout:string,stderr:string}} TurnsResult */

/** @typedef {{kind:'text',text:string}|{kind:'missing'}|{kind:'error',reason:string}} AskFileSource */

/** @typedef {{draft?:boolean,done?:boolean,latestReport:Report|null,currentRequest:number|null}} UserReportContext */

/** @typedef {{taskId:string,ask:number,openId:string,step:number,attempt:number,command:string,commandSha256:string,cwd:string,at:string,workspaceId?:string,paneId?:string|null,notStarted?:boolean}} WorkRunRecord */
export function validateWorkRunRecord(value){return Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>['taskId','ask','openId','step','attempt','command','commandSha256','cwd','at','workspaceId','paneId','notStarted'].includes(key))&&typeof value.taskId==='string'&&value.taskId!=='cos'&&VALID_ID.test(value.taskId)&&Number.isInteger(value.ask)&&value.ask>=1&&value.ask<=9999&&typeof value.openId==='string'&&VALID_UUID.test(value.openId)&&Number.isInteger(value.step)&&value.step>=0&&value.step<LIMITS.workCommands&&Number.isInteger(value.attempt)&&value.attempt>=1&&value.attempt<=LIMITS.runAttempts&&typeof value.command==='string'&&value.command.trim()&&[...value.command].length<=LIMITS.commandChars&&!/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u.test(value.command)&&typeof value.commandSha256==='string'&&/^[a-f0-9]{64}$/.test(value.commandSha256)&&typeof value.cwd==='string'&&value.cwd.startsWith('/')&&!value.cwd.includes('\0')&&isTimestamp(value.at)&&(!Object.hasOwn(value,'paneId')||value.paneId===null||typeof value.paneId==='string'&&VALID_PANE.test(value.paneId))&&(!Object.hasOwn(value,'notStarted')||typeof value.notStarted==='boolean'));}

export function validateWorkExit(value){return Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&isTimestamp(value.at)&&(Number.isInteger(value.code)&&value.code>=0&&value.code<=255&&value.signal===null||value.code===null&&typeof value.signal==='string'&&/^SIG[A-Z0-9]+$/.test(value.signal)));}

/** @typedef {'received'|'woken'|'unrecorded'|'routed'|'ask'|'no-reply'|'seen'|'replied'} SlackStage */
/** @typedef {{task:string,title:string|null,request:number|null,current:number|null,archived:boolean,report:{state:string,at:string,text:string}|null}} SlackRoute */
/** @typedef {{id:string,url:string,from:string|null,channel:string,postedAt:string,postedUntil:string|null,count:number,needs:'me'|'group',summary:string|null,stage:SlackStage,stageAt:string|null,routes:SlackRoute[],ask:{number:number,state:'waiting'|'answered'|'withdrawn'|'missing'}|null,reason:string|null}} SlackIntakeItem */
/** @typedef {{ok:true,counts:Record<SlackStage,number>,pending:number,oldestPendingAt:string|null,latest:{postedAt:string,from:string|null,channel:string,stage:SlackStage}|null,items:SlackIntakeItem[],omitted:number,partial:boolean}|{ok:false,reason:string}} SlackIntake */
export const SLACK_STAGES=Object.freeze(['received','woken','unrecorded','routed','ask','no-reply','seen','replied']);
const intakeStage=enumeration(SLACK_STAGES);
const intakeMeta={postedAt:timestamp,from:nullable(slackText(120)),channel:slackText(80),stage:intakeStage};
const intakeRoute=object({
  task:string,title:nullable(string),request:nullable(integer),current:nullable(integer),archived:boolean,
  report:nullable(object({state:enumeration(Object.values(REPORT)),at:timestamp,text:slackText(200)})),
});
const intakeItem=object({
  ...intakeMeta,id:slackId,url:scalar(validSlackUrl,'Slack URL が不正'),postedUntil:nullable(timestamp),
  count:scalar(v=>Number.isInteger(v)&&v>=1&&v<=999,'count は1〜999'),needs:enumeration(['me','group']),
  summary:nullable(slackText(200)),stageAt:nullable(timestamp),routes:array(intakeRoute),
  ask:nullable(object({number:integer,state:enumeration(['waiting','answered','withdrawn','missing'])})),reason:nullable(slackText(200)),
});
const intakeShape=object({
  counts:object(Object.fromEntries(SLACK_STAGES.map(stage=>[stage,integer]))),pending:integer,
  oldestPendingAt:nullable(timestamp),latest:nullable(object(intakeMeta)),items:array(intakeItem),omitted:integer,partial:boolean,
});
export function validateSlackIntake(value){
  const errors=[],path='slackIntake';
  if(!object({ok:boolean})(value,path,errors))return errors;
  if(!value.ok){object({reason:string})(value,path,errors);return errors;}
  intakeShape(value,path,errors);
  if(errors.length)return errors;
  const {items,counts,omitted}=value;
  if(SLACK_STAGES.reduce((n,key)=>n+counts[key],0)!==items.length+omitted)errors.push(path+'.counts: 合計が不整合');
  if(items.length>LIMITS.slackItems||new Set(items.map(i=>i.id)).size!==items.length)errors.push(path+'.items: 上限または重複');
  for(const {stage,routes,ask,reason} of items){
    if(stage!=='replied'&&(stage==='routed')!==(routes.length>0))errors.push(path+'.routes: 段階と不整合');
    if((stage==='ask')!==(ask!==null))errors.push(path+'.ask: 段階と不整合');
    if((stage==='no-reply')!==(reason!==null))errors.push(path+'.reason: 段階と不整合');
    if(routes.some(r=>r.archived&&(r.report!==null||r.current!==null)))errors.push(path+'.routes: 片付け済みの報告または現在の依頼');
  }
  return errors;
}

export const WAITS=Object.freeze({
  staleMs:72*3600000,prIdleMs:72*3600000,noReviewerMs:24*3600000,snoozeMaxMs:14*86400000,
  freshDaily:5,importDaily:5,importVisible:5,queueMaxMs:48*3600000,quietFrom:22,quietTo:9,
  refreshMs:600000,refreshBudgetMs:60000,factMaxAgeMs:10800000,unknownGraceMs:10800000,slackCallsPerRun:20,
});
export const WAIT_KINDS=Object.freeze(['slack-reply','pr','datetime','manual']);
/** @typedef {{kind:'pr',url:string,expect:'merged'|'released'|'review',since:string|null}|{kind:'slack-reply',url:string,since:string,from:string[]}|{kind:'datetime',due:string}|{kind:'manual'}} WaitTarget */
/** @typedef {WaitTarget & {v:1,op:'add',at:string,id:string,what:string,then:string,look:string,impact:'high'|'mid'|'low',origin:'cli'|'auto'|'import',task:string|null,ref:string|null,label:string|null,src:string|null}} WaitAdd */
/** @typedef {{kind:'wait-met'|'wait-stale'|'pr-idle'|'pr-no-reviewer'|'wait-unregistered'|'waits-queue'|'check-error',id:string,message:string,time:number,impact?:string,origin?:string,pr?:string,datetime?:boolean}} WaitRow */
/** @typedef {{v:1,at:string} & ({op:'close',id:string,reason:'met'|'dropped',note?:string}|{op:'assign',id:string,task:string}|{op:'snooze',id:string,until:string,note?:string}|{op:'none',task:string,note:string}|{op:'seal',task:string,carried:string[]})} WaitChange */
/** @typedef {WaitAdd|WaitChange} WaitEvent */
/** @typedef {{okAt?:number,attempt?:number,error?:string,failedAt?:number}} WaitRead */
/** @typedef {WaitRead & {state?:'OPEN'|'MERGED'|'CLOSED',title?:string,mine?:boolean,draft?:boolean,activity?:number,requests?:number|null,review?:number,merged?:number,closed?:number,oid?:string,released?:number,compare?:WaitRead}} WaitPrFact */
/** @typedef {WaitRead & {oldest?:string,messages?:{ts:string,user:string}[]}} WaitThread */
/** @typedef {{started?:number,error?:string|null,prs?:Record<string,WaitPrFact>,threads?:Record<string,WaitThread>,retryAt?:number}} WaitFacts */
