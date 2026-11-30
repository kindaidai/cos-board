import {firstCharacters} from '../parse/first-characters.js';
import {cardForTarget} from '../parse/ticket.js';
import { COS_TASK_ID, TURN, LIMITS, STATE, STATUS, REPORT, ROLE } from '../contract.js';
import { ledgerTime } from './updated-at.js';

export function buildTurns(cards, now, {cosAsks,cos}={}) {
  const turns=new Map();
  // 見出しと同じ問いの文は、同じ行に 2 回出さない。
  const add=turn=>{
    const place=turn.workspace?.id.replace(/^w/,'');
    turn={form:null,paneOnly:false,leadPaneId:null,...turn,label:turn.label??(place && turn.askFile ? `${place}-${Number.parseInt(turn.askFile)}` :
      place && (turn.taskId || turn.permission) && turn.kind===TURN.PERMISSION ? `${place}-p${turn.paneId.split(':p')[1]}` : null)};
    if (!turns.has(turn.key)) turns.set(turn.key,turn.question===turn.summary ? {...turn,question:''} : turn);};
  for (const card of cards) {
    const isTask=card.kind==='task';
    const base={ticket:card.ticket??null,prs:card.prs??[],taskId:isTask ? card.id : null,title:isTask ? card.title : card.workspace.label,
      workspace:card.workspace ? {id:card.workspace.id,number:card.workspace.number} : null,
      permission:null,deadline:null,canAnswer:false,openId:null,answerBlocked:null,paneId:null,askFile:null,question:'',options:[],canFocus:isTask ? card.canFocus : true,direct:!isTask,since:null,sinceSource:null};
    const asks=isTask ? card.asks ?? [] : [];
    const pending=asks.filter(a=>!a.answered && !a.stale);
    for (const ask of pending) add({...base,key:'ask:'+card.id+':'+ask.file,kind:TURN.ASK,form:ask.form??'question',paneOnly:ask.paneOnly??false,leadPaneId:card.panes.find(p=>p.role===ROLE.LEAD)?.paneId??null,askFile:ask.file,question:ask.question,options:ask.options,
      deadline:ask.deadline??null,canAnswer:ask.canAnswer??false,openId:ask.openId??null,answerBlocked:ask.answerBlocked?.reason??null,
      summary:firstCharacters(ask.title || ask.question,LIMITS.summaryChars),since:ask.since,sinceSource:ask.since ? 'file' : null});
    const blocked=card.panes.filter(p=>p.status===STATUS.BLOCKED);
    for (const pane of blocked) {
      const summary=pane.prompt?.ok ? pane.prompt.question || '許可や入力を待っています' : '画面を読めません（'+(pane.prompt?.reason ?? '未読')+'）';
      add({...base,key:'pane:'+pane.paneId,kind:TURN.PERMISSION,paneId:pane.paneId,
        permission:pane.permission??null,permissionSeq:pane.permissionSeq??null,
        question:pane.prompt?.ok ? pane.prompt.question : '',options:pane.prompt?.ok ? pane.prompt.options : [],
        summary:firstCharacters((card.isCos ? 'CoS が聞いています: ' : '')+summary,LIMITS.summaryChars),
        since:pane.blockedSince,sinceSource:pane.blockedSince ? 'observed' : null});
    }
    if (!isTask) continue;
    const action=/^(?:ユーザー|あなた)[:：]\s*(.*)/.exec(card.nextAction);
    const report=card.latestReport?.state===REPORT.USER &&
      !(card.currentRequest != null && card.latestReport.request < card.currentRequest) ? card.latestReport : null;
    const allFound=text=>{
      const refs=[...text.matchAll(/ask\/(\d+)(?:\.md)?/g)].map(m=>+m[1]);
      return refs.length && refs.every(n=>asks.some(a=>a.number===n&&(a.answered||!a.stale)));
    };
    // 参照先が回答済み、または一覧に出ている問いなら、待ちの行を重ねない。
    const candidates=[action?.[1],report?.text].filter(text=>text!==undefined && text!==null);
    let text=candidates.find(text=>!allFound(text));
    if (text===undefined && !candidates.length && card.ledgerState===STATE.USER && !pending.length && !blocked.length) text=card.nextAction || 'あなたの作業を待っています';
    if (text===undefined) continue;
    const since=report?.at ?? ledgerTime(card.ledgerUpdatedRaw,now);
    const kind=/ask\/\d+/.test(text) ? TURN.ASK : /マージ|merge/i.test(text) ? TURN.MERGE : TURN.MANUAL;
    add({...base,key:'task:'+card.id,kind,summary:firstCharacters(text,LIMITS.summaryChars),since,sinceSource:since ? report ? 'report' : 'ledger' : null});
  }
  for(const ask of cosAsks?.asks??[])if(!ask.answered)add({
    permission:null,ticket:cardForTarget(ask.body,cards)?.ticket??null,prs:cardForTarget(ask.body,cards)?.prs??[],key:`ask:${COS_TASK_ID}:${ask.file}`,label:`${COS_TASK_ID}-${ask.number}`,taskId:COS_TASK_ID,title:'CoS の確認',kind:TURN.ASK,form:ask.form??'question',paneOnly:ask.paneOnly??false,leadPaneId:cos?.paneId??null,askFile:ask.file,
    workspace:cos?{id:cos.workspaceId,number:cos.number}:null,canFocus:Boolean(cos),direct:false,paneId:null,
    question:ask.question,options:ask.options,deadline:ask.deadline??null,canAnswer:ask.canAnswer??false,
    openId:ask.openId??null,answerBlocked:ask.answerBlocked?.reason??null,
    summary:firstCharacters(ask.title||ask.question,LIMITS.summaryChars),since:ask.since,sinceSource:ask.since?'file':null,
  });
  return [...turns.values()].sort((a,b)=>(a.deadline===null)-(b.deadline===null) || (a.deadline&&b.deadline ? Date.parse(a.deadline)-Date.parse(b.deadline) : 0) || (a.since===null)-(b.since===null) || (Date.parse(a.since)-Date.parse(b.since) || 0) || a.key.localeCompare(b.key));
}
