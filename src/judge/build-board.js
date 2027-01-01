import {mentionIds} from '../../public/slack-mentions.js';
import {boardMentionTexts} from './mention-texts.js';
import {buildSlackIntake} from './slack-intake.js';
import {mergeAuto} from './merge-auto.js';
import {workRunView} from '../answer/work-run.js';
import {permissionToken,permissionSendView} from '../answer/permission-send.js';
import {askUsable} from '../parse/ask.js';
import {runChecks,checkError} from '../check/checks.js';
import {CHECK,PHASE} from '../contract.js';
import {buildSlackFeed} from './slack-feed.js';
import {mergeVerdicts, settledUrls} from './pr-marks.js';
import {prStage} from './pr-stage.js';
import {paneSendView} from '../answer/pane-send.js';
import {permissionView} from './permission-view.js';
import {ticketFromBrief} from '../parse/ticket.js';
import {collectPrSources,prsFromSources} from '../parse/pr.js';
import { buildCosAsks } from './cos-asks.js';
import { answerability } from '../answer/answerability.js';
import { askState, heartbeatAlive } from '../answer/state.js';
import { leadAgent } from './lead-agent.js';
import { legacyAnswers } from './task-asks.js';
import { currentRequest, lateReport, latestRequestReport, reopenedRequest } from './current-request.js';
import { taskDiagnostics } from './diagnostics.js';
import { taskAsks } from './task-asks.js';
import { buildTurns } from './turns.js';
import { parsePromptScreen } from '../parse/prompt-screen.js';
import { COS_TASK_ID, LIMITS, COLUMN, COLUMNS, STATE, STATUS, REPORT, ROLE, validateSlackFeed, validateSlackIntake, validateBoard } from '../contract.js';
import { parseLedger } from '../parse/ledger.js';
import { parseTaskState } from '../parse/task-state.js';
import { parseReportLog } from '../parse/report-log.js';
import { parseHerdr } from '../parse/herdr.js';
import { parseCosSession, parseCosState } from '../parse/cos-state.js';
import { judgeTask } from './judge-task.js';
import { ledgerTime, updatedAt } from './updated-at.js';

const error = (source, name) => source?.reason ?? `${name} がありません`;
const parseFile = (source, parse, name) => source?.kind === 'text' ? parse(source.text) : {value: null, errors: [{line: 1, message: error(source, name)}]};
const parseCommand = (source, kind) => source?.ok ? parseHerdr(source.stdout, kind) : {value: [], warnings:[],dropped:0,errors: [{line: 1, message: error(source, `Herdr ${kind}`)}]};

/** @typedef {(ids:string[])=>Record<string,string>|null} SlackNamesLookup */
/** @returns {import('../contract.js').Board} */
export function buildBoard(sources, now, {mergeAutoEnabled=true,answerEnabled=false,ticketBaseUrl=null,prRepos={},paneSends=null,paneQueue=null,permissionSends=null,prStatuses=null,slackSeen=null,slackNames=/** @type {SlackNamesLookup|null} */(null),check=null}={}) {
  const ledger = parseFile(sources.ledger, parseLedger, '台帳');
  const workspaces = parseCommand(sources.workspaces, 'workspaces');
  const agents = parseCommand(sources.agents, 'agents');
  const herdrErrors = [...workspaces.errors, ...agents.errors];
  const herdrWarnings=[...workspaces.warnings,...agents.warnings];
  const herdr = {ok: herdrErrors.length === 0, warnings:herdrWarnings,workspacesPartial:workspaces.dropped>0,agentsPartial:agents.dropped>0,workspaces: workspaces.value, agents: agents.value};
  const cos = parseFile(sources.cosState, parseCosState, 'cos.state');
  const board = {generatedAt: now.toISOString(), refreshSeconds: 1,
    ledger: ledger.value ? {ok: true, lastSync: ledger.value.lastSync, limit: ledger.value.limit, activeCount: ledger.value.rows.length} : {ok: false, reason: ledger.errors.map(e => e.message).join(' / ')},
    herdr: herdr.ok ? {ok: true,...(herdr.agentsPartial||herdr.workspacesPartial?{agentsPartial:herdr.agentsPartial,workspacesPartial:herdr.workspacesPartial}:{})} : {ok: false, reason: herdrErrors.map(e => e.message).join(' / ')},
    turns: [], cos: null, alerts: [], drafts: [], columns: COLUMNS.map(([key, title]) => ({key, title, available: key === COLUMN.UNLISTED ? herdr.ok : Boolean(ledger.value), cards: []}))};
  if (!board.ledger.ok) board.alerts.push({level: 'error', message: `台帳を取得できません: ${board.ledger.reason}。取得できた workspace はすべて台帳に無いセッションとして表示します`});
  else for (const e of ledger.errors) board.alerts.push({level: 'warn', message: `台帳 ${e.line} 行: ${e.message}`});
  if (!board.herdr.ok) board.alerts.push({level: 'error', message: `Herdr を取得できません: ${board.herdr.reason}`});
  if(herdrWarnings.length)board.alerts.push({level:'warn',message:`Herdr の一覧: 読めない行 ${herdrWarnings.length} 件（${herdrWarnings[0]}）`});
  if (cos.errors.length) board.alerts.push({level: 'warn', message: `CoS の識別情報: ${cos.errors.map(e => e.message).join(' / ')}`});
  const byWorkspace = new Map(workspaces.value.map(w => [w.workspace_id, w]));
  const associated = new Set();
  const roleOrder = [ROLE.LEAD, ROLE.SIBLING, ROLE.OTHER];
  const panesFor = (id, {lead = null, taskId = null} = {}) => agents.value.filter(a => a.workspace_id === id).map(a => {
    const cwd = sources.home && (a.cwd === sources.home || a.cwd.startsWith(`${sources.home}/`)) ? `~${a.cwd.slice(sources.home.length)}` : a.cwd;
    const role = a.pane_id === lead?.pane && a.name === lead?.name ? ROLE.LEAD :
      taskId && a.name?.startsWith(`${taskId}-`) && a.name.length > taskId.length + 1 ? ROLE.SIBLING : ROLE.OTHER;
    const result={paneId:a.pane_id, name:a.name, role, repo:cwd.split('/').filter(Boolean).at(-1) ?? '',
      agent:a.agent, status:a.agent_status,
      permission:a.agent_status===STATUS.BLOCKED && ((taskId && ledger.value?.rows.some(row=>row.id===taskId && row.ledgerStateRaw!==STATE.DRAFT)) || a.pane_id===cos.value) ? permissionView(sources.permissionScreens?.[a.pane_id],a.agent) : null,
      permissionSeq:sources.permissionScreens?.[a.pane_id]?.seq??null,
      prompt:a.agent_status === STATUS.BLOCKED ? (sources.prompts?.[a.pane_id]?.ok ? {ok:true,...parsePromptScreen(sources.prompts[a.pane_id].stdout)} : {ok:false,reason:sources.prompts?.[a.pane_id]?.reason ?? '画面未読'}) : null,
      blockedSince:a.agent_status === STATUS.BLOCKED ? sources.blockedSince?.[a.pane_id] ?? null : null, cwd, title:a.terminal_title_stripped};
    if(result.permission?.readable)result.permissionSend=permissionSendView({enabled:answerEnabled&&permissionSends!==null&&(permissionSends.size<LIMITS.permissionSends||permissionSends.has(permissionToken({paneId:a.pane_id,seq:result.permissionSeq,permission:result.permission}))),paneId:a.pane_id,seq:result.permissionSeq,permission:result.permission,attempt:permissionSends?.get(permissionToken({paneId:a.pane_id,seq:result.permissionSeq,permission:result.permission}))});
    return result;
  }).sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role) || a.paneId.localeCompare(b.paneId, 'en', {numeric:true}));
  const verdicts=[],checkTasks=[];
  for (const row of ledger.value?.rows ?? []) {
    const taskSources = sources.tasks?.[row.id] ?? {};
    const state = parseFile(taskSources.state, parseTaskState, 'state.md');
    const reports = taskSources.report?.kind === 'missing' ? {value: [], errors: []} : parseFile(taskSources.report, parseReportLog, 'report.log');
    reports.value ??= [];
    if (row.workspace) associated.add(row.workspace);
    if (state.value?.workspace) associated.add(state.value.workspace);
    const lead = taskSources.lead?.kind === 'text' ? taskSources.lead.text.split(/\r?\n/)[0].replace(/\s/g, '') : null;
    const leadHerdr = taskSources.leadHerdr?.kind === 'text' ? taskSources.leadHerdr.text.split(/\r?\n/)[0].replace(/\s/g, '') || null : null;
    const current = currentRequest(state.value);
    const currentReport = latestRequestReport(state.value, reports, current);
    const questions = taskAsks({asks:taskSources.asks,brief:taskSources.brief,state:state.value,currentRequest:current,report:currentReport,reports:reports.value,records:taskSources.records});
    const marks=mergeVerdicts({asks:questions.asks,files:taskSources.asks?.files});
    verdicts.push(...marks);
    const legacy=legacyAnswers(taskSources.brief,state.value,reports.value,taskSources.records);
    for(const ask of questions.asks){
      const record=taskSources.records?.find(r=>r.number===ask.number);
      if(ask.paneOnly&&['waiting','error'].includes(ask.state))ask.paneSend=paneSendView({paneQueue,enabled:answerEnabled,ledgerReady:paneSends!==null,row,state:state.value,lead,leadHerdr,herdr,ask,record,mixedProtocol:Boolean(record&&!record.answer&&legacy.has(ask.number)),taskId:row.id,attempt:paneSends?.get(`${row.id}:${ask.number}:${ask.openId}`)});
      const run=workRunView({enabled:answerEnabled,ledgerReady:Boolean(sources.workRuns),row,state:state.value,lead,leadHerdr,herdr,ask,record,mixedProtocol:Boolean(record&&!record.answer&&legacy.has(ask.number)),taskId:row.id,records:sources.workRuns?.entries??[],runner:sources.workRuns?.runner,now:+now});if(run)ask.run=run;
      if(answerEnabled&&['waiting','error'].includes(ask.state)){
        const eligibility=answerability({enabled:answerEnabled,row,state:state.value,lead,leadHerdr,herdr,
          ask:{...ask,open:record?.open,mixedProtocol:Boolean(record&&!record.answer&&legacy.has(ask.number))}});
        ask.canAnswer=eligibility.ok;
        ask.answerBlocked=eligibility.ok?null:{code:eligibility.code,reason:eligibility.reason};
      }
      if(ask.state==='waiting'){
        const merge=mergeAuto(ask,prStatuses,mergeAutoEnabled);
        if(merge)ask.merge=merge;
      }
    }
    const decision = judgeTask({row, state: state.value, reports, lead, leadHerdr, herdr, asks:questions.asks, now});
    const workspace = row.workspace ? byWorkspace.get(row.workspace) : null;
    const prMarks = {
      first: marks.filter(m=>m.waiting).sort((a,b)=>a.number-b.number).map(m=>m.url),
      last: marks.filter(m=>!m.waiting).sort((a,b)=>b.number-a.number).map(m=>m.url),
    };
    const latest = reports.value.at(-1);
    const prs = prsFromSources(row.prs, [latest?.text,currentReport?.text].join('\n'), prRepos, prMarks);
    const completion = {
      reopenedRequest: reopenedRequest(state.value, reports),
      ledgerUpdatedAt: ledgerTime(row.ledgerUpdatedRaw, now),
      reportsReadable: reports.errors.length === 0,
      latestReport: reports.value.findLast(r => r.state !== REPORT.NOTE) ?? null,
    };
    const ledgerDone = row.ledgerStateRaw === STATE.DONE;
    const card = {kind: 'task', ticket:ticketFromBrief(taskSources.brief?.text,row.area,ticketBaseUrl), currentRequest: current, diagnostics:[...taskDiagnostics({state,reports,brief:taskSources.brief}),...questions.diagnostics], id: row.id, title: row.title, area: row.area, type: row.type, repos: row.repos, prs,
      nextAction: row.nextAction, state: decision.state, ledgerState: Object.values(STATE).includes(row.ledgerStateRaw) ? row.ledgerStateRaw : null,
      ledgerStateRaw: row.ledgerStateRaw, basis: decision.basis, rule: decision.rule, reason: decision.reason, needsCheck: decision.needsCheck, badges: decision.badges,
      latestReport: completion.latestReport, latestNote: reports.value.findLast(r => r.state === REPORT.NOTE) ?? null,
      ...updatedAt(row.ledgerUpdatedRaw, reports.value, now), ledgerUpdatedRaw: row.ledgerUpdatedRaw,
      workspace: row.workspace ? {id: row.workspace, number: workspace?.number ?? null, present: herdr.ok ? Boolean(workspace) : null} : null,
      asks:questions.asks,askError:questions.askError, canFocus: decision.canFocus,
      waiter:{alive:heartbeatAlive(taskSources.heartbeat,lead,+now)},
      leadWorking:leadAgent({row,state:state.value,lead,leadHerdr,herdr})?.agent_status===STATUS.WORKING,
      // 再開の形跡がない台帳完了か、片付け完了（規則 10d）で、移動できる workspace だけ閉じられる
      canClose: decision.canFocus && ((ledgerDone && completion.reopenedRequest === null && lateReport(completion) === null)
        || decision.rule === '10d'),
      panes: herdr.ok && row.workspace ? panesFor(row.workspace, {lead:state.value?.lead, taskId:row.id}) : []};
    if(check!==null){
      // 表示の5件制限を適用せず、現在の依頼の状態報告をすべて含める。
      const inspectPrs = check.prFacts && decision.rule === '10c';
      const texts = inspectPrs ? reports.value
        .filter(r=>r.request===current && (r.state!==REPORT.NOTE || r===latest))
        .reverse().map(r=>r.text) : [];
      const refs = inspectPrs ? collectPrSources(row.prs,texts.join('\n'),prRepos,prMarks)
        : {prUrls:[],unresolvedPr:false};
      checkTasks.push({id:row.id,requests:(state.value?.requests??[]).map(({number,delivery})=>({number,delivery})),...refs,resident:Boolean(state.value?.resident),cancel:state.value?.phase===PHASE.CANCEL,
        leadPane:leadAgent({row,state:state.value,lead,leadHerdr,herdr})?.pane_id??null,
        draft:row.ledgerStateRaw===STATE.DRAFT,done:ledgerDone,rule:decision.rule,workspace:row.workspace,workspacePresent:herdr.ok?Boolean(workspace):null,
        // 立て直しを促すので、重複・起動の途中・別名の記録の読み取り失敗では「居ない」と言い切らない。
        leadMissing:decision.rule==='6' && decision.basis==='herdr' && decision.state===STATE.LOST &&
          herdr.agents.filter(a=>a.name===row.id).length<2 && taskSources.leadHerdr?.kind!=='error' &&
          Boolean(state.value?.lead?.pane) && ![PHASE.RESERVED,PHASE.WORKSPACE].includes(state.value?.phase),
        stateTrusted:Boolean(state.value?.structureTrusted&&state.value?.requestsTrusted),...completion,currentRequest:current,currentReport,reports:reports.value,
        asks:questions.asks,askFiles:(taskSources.checkAsks??(taskSources.asks?.kind==='list'?taskSources.asks.files:[])).map(file=>({number:Number.parseInt(file.name),readable:askUsable(file.source)})),records:taskSources.records??[],reportText:taskSources.report?.text??null,stateText:taskSources.state?.text??null,briefText:taskSources.brief?.text??null});
    }
    if (decision.column === COLUMN.DRAFTS) board.drafts.push(card);
    else board.columns.find(c => c.key === decision.column).cards.push(card);
  }
  if (herdr.ok) for (const workspace of workspaces.value) {
    if (associated.has(workspace.workspace_id)) continue;
    const panes = panesFor(workspace.workspace_id);
    if (!panes.length && board.ledger.ok) continue;
    const blocked = panes.some(p => p.status === STATUS.BLOCKED);
    const card = {kind: 'session', workspace: {id: workspace.workspace_id, number: workspace.number, label: workspace.label},
      isCos: panes.some(p => p.paneId === cos.value), blocked, panes};
    board.columns.find(c => c.key === (blocked ? COLUMN.USER : COLUMN.UNLISTED)).cards.push(card);
  }
  const compare = (a, b) => {
    if (a.kind !== b.kind) return a.kind === 'task' ? -1 : 1;
    if (a.kind === 'session') return (a.workspace.number??Infinity) - (b.workspace.number??Infinity);
    return Number(Boolean(b.needsCheck)) - Number(Boolean(a.needsCheck)) ||
      (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || a.id.localeCompare(b.id, 'en');
  };
  board.drafts.sort(compare);
  board.columns.forEach(c => c.cards.sort(compare));
  const cosAgent=herdr.ok ? agents.value.find(a=>a.pane_id===cos.value && byWorkspace.has(a.workspace_id)) : null;
  board.cos=cosAgent ? {status:cosAgent.agent_status,workspaceId:cosAgent.workspace_id,paneId:cosAgent.pane_id,number:byWorkspace.get(cosAgent.workspace_id).number} : null;
  board.cosAsks=buildCosAsks({source:sources.cos,cos:{pane:cos.value,session:parseCosSession(sources.cosState?.text??'')},herdr,now,enabled:answerEnabled,reserved:ledger.value?.rows.some(r=>r.id===COS_TASK_ID)});
  for(const message of [board.cosAsks.error,board.cosAsks.needsCheck])if(message)board.alerts.push({level:'warn',message:'CoS の確認: '+message});
  board.turns=buildTurns([...board.drafts,...board.columns.flatMap(c=>c.cards)],now,{cosAsks:board.cosAsks,cos:board.cos});
  const settled=settledUrls(verdicts);
  const urls=[...new Set([...board.drafts,...board.columns.flatMap(c=>c.cards)].flatMap(c=>(c.prs??[]).map(p=>p.url)))].sort();
  board.prStages=urls.map(url=>prStage({url,entry:prStatuses?.entries.get(url),problem:prStatuses?.problem,enabled:prStatuses!==null,settled:settled.has(url),now}));
  const titles=new Map((ledger.value?.rows??[]).map(row=>[row.id,row.title]));
  try{
    const source=sources.slackFeed;
    const markBlocked=slackSeen===null?'state-dir':!answerEnabled?'answers-off':null;
    const relatedSource=source?.kind==='list'?{...source,records:source.records.filter(record=>record.related?.some(id=>titles.has(id)))}:source;
    board.slack=buildSlackFeed({source:relatedSource,seen:slackSeen??new Map(),titles,markBlocked,now});
    if(board.slack!==null&&validateSlackFeed(board.slack).length)throw Error('Slack の契約違反');
    if(board.slack?.ok&&board.slack.problemCount){
      const first=source.errors[0],reason=board.slack.problems[0]??(first?`${first.file} ${first.line} 行: ${first.message}`:null);
      board.alerts.push({level:'warn',message:`Slack の記録: 読めない行 ${board.slack.problemCount} 件`+(reason?`（${reason}）`:'')});
    }
  }catch{board.slack={ok:false,reason:'Slack の記録を処理できません'};console.error('Slack の記録を処理できません');}
  for(const card of [...board.drafts,...board.columns.flatMap(column=>column.cards)]){
    if(card.kind!=='task')continue;const items=board.slack?.ok?board.slack.items.filter(item=>item.related?.some(task=>task.id===card.id)):[];
    card.slack=items.length?{open:items.filter(item=>!item.handled&&!item.reference).length,reference:items.filter(item=>item.reference).length,handled:items.filter(item=>item.handled).length}:null;
  }
  if(board.slack?.ok===false)board.alerts.push({level:'warn',message:'Slack の記録を読めません: '+board.slack.reason});
  board.slackIntake=null;
  if(check!==null){
    const cosBrokenAsks=board.cosAsks.asks.filter(a=>a.state==='error'||a.rewritten).map(a=>a.number);
    try{board.checks=runChecks({now,limits:check.limits,prFacts:check.prFacts,ledger,herdr,tasks:checkTasks,cosRecords:sources.cos?.records??[],cosBrokenAsks,slack:{source:sources.slackFeed??null,seen:slackSeen??new Map()},extras:check.extras});}
    catch(error){board.checks=[checkError('検査を処理できません: '+error.message)];}
    try{
      const {slackTriage:triage,events,archive}=check.extras??{};
      board.slackIntake=buildSlackIntake({source:sources.slackFeed,now,limits:check.limits,seen:slackSeen,triage,events,archive,
        tasks:checkTasks,titles,cosRecords:sources.cos?.records,cosBrokenAsks});
      if(board.slackIntake&&validateSlackIntake(board.slackIntake).length)throw Error('Slack の受け取りの契約違反');
    }catch{
      board.slackIntake={ok:false,reason:'Slack の受け取りを処理できません'};
      board.alerts.push({level:'warn',message:board.slackIntake.reason});
    }
    if(check.onWaitIdleUrls){
      const candidates=new Set(board.checks.filter(row=>row.kind==='wait-idle').map(row=>row.id));
      check.onWaitIdleUrls([...new Set(checkTasks.filter(task=>candidates.has(task.id)).flatMap(task=>task.prUrls))]);
    }
    const lines=board.checks.filter(row=>row.kind!=='unreadable'||row.id==='inbox'||row.id==='relay'),limit=check.limits?.bandLines??CHECK.bandLines,visible=lines.length>limit?Math.max(0,limit-1):limit;
    for(const row of lines.slice(0,visible))board.alerts.push({level:['check-error','watch-dead','slack-watch-stale','check-gap'].includes(row.kind)?'error':'warn',message:`見落としの検査: ${row.id} ${row.message}`});
    if(lines.length>limit)board.alerts.push({level:lines.slice(visible).some(row=>['check-error','watch-dead','slack-watch-stale','check-gap'].includes(row.kind))?'error':'warn',message:`見落としの検査: ほか ${lines.length-visible} 件`});
  }
  if(slackNames){
    try{
      const names=slackNames(mentionIds(boardMentionTexts(board),LIMITS.slackNameIds));
      if(names!==null)board.slackNames=names;
    }catch{
      console.error('Slack の名前: 対応を読み取れません');
    }
  }
  const errors = validateBoard(board);
  if (errors.length) throw new Error(`ボードの契約違反: ${errors.join(' / ')}`);
  return board;
}
