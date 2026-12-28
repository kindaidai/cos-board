import {turnCategory} from './turn-category.js';
import {liveUserReport} from './current-request.js';
import {firstCharacters} from '../parse/first-characters.js';
import {cardForTarget} from '../parse/ticket.js';
import { COS_TASK_ID, TURN, LIMITS, STATE, STATUS, ROLE } from '../contract.js';
import { ledgerTime } from './updated-at.js';

export function buildTurns(cards, now, {cosAsks,cos}={}) {
  const turns=new Map();
  // 見出しと同じ問いの文は、同じ行に 2 回出さない。
  const add=(turn,body)=>{
    const category=turnCategory({kind:turn.kind,form:turn.form,title:turn.summary,body});
    turn={needsMac:false,form:null,paneOnly:false,leadPaneId:null,label:null,...turn,subject:turn.subject??turn.title,category};
    if (!turns.has(turn.key)) turns.set(turn.key,turn.question===turn.summary ? {...turn,question:''} : turn);};
  for (const card of cards) {
    const isTask=card.kind==='task';
    const base={ticket:card.ticket??null,prs:card.prs??[],taskId:isTask ? card.id : null,title:isTask ? card.title : card.workspace.label,
      workspace:card.workspace ? {id:card.workspace.id,number:card.workspace.number} : null,
      permission:null,deadline:null,canAnswer:false,openId:null,answerBlocked:null,paneId:null,askFile:null,question:'',options:[],canFocus:isTask ? card.canFocus : true,direct:!isTask,since:null,sinceSource:null};
    const asks=isTask ? card.asks ?? [] : [];
    const pending=asks.filter(a=>!a.answered && !a.stale);
    for (const ask of pending) add({...base,key:'ask:'+card.id+':'+ask.file,kind:TURN.ASK,merge:ask.merge,form:ask.form??'question',needsMac:ask.needsMac??false,paneOnly:ask.paneOnly??false,leadPaneId:card.panes.find(p=>p.role===ROLE.LEAD)?.paneId??null,askFile:ask.file,question:ask.question,options:ask.options,
      subject:ask.subject,label:`${card.id}-${ask.number}`,
      deadline:ask.deadline??null,canAnswer:ask.canAnswer??false,openId:ask.openId??null,answerBlocked:ask.answerBlocked?.reason??null,
      summary:firstCharacters(ask.title || ask.question,LIMITS.summaryChars),since:ask.since,sinceSource:ask.since ? 'file' : null},ask.body);
    const blocked=card.panes.filter(p=>p.status===STATUS.BLOCKED);
    for (const pane of blocked) {
      // 札は agents タブの名前から作る。名前の無い pane は、タスクならタスク ID、CoS 本人の pane なら cos。pane 番号を読めなければ札を付けない。
      const agentName=pane.name || base.taskId || (cos?.paneId && pane.paneId===cos.paneId ? COS_TASK_ID : null);
      const paneNumber=/:p([A-Za-z0-9]+)$/.exec(pane.paneId)?.[1];
      const summary=pane.prompt?.ok ? pane.prompt.question || '許可や入力を待っています' : '画面を読めません（'+(pane.prompt?.reason ?? '未読')+'）';
      add({...base,key:'pane:'+pane.paneId,kind:TURN.PERMISSION,paneId:pane.paneId,
        label:agentName && paneNumber ? `${agentName}-p${paneNumber}` : null,
        permission:pane.permission??null,permissionSeq:pane.permissionSeq??null,...(pane.permissionSend?{permissionSend:pane.permissionSend}:{}),
        question:pane.prompt?.ok ? pane.prompt.question : '',options:pane.prompt?.ok ? pane.prompt.options : [],
        summary:firstCharacters((card.isCos ? 'CoS が聞いています: ' : '')+summary,LIMITS.summaryChars),
        since:pane.blockedSince,sinceSource:pane.blockedSince ? 'observed' : null});
    }
    if (!isTask) continue;
    const action=/(?:^|[\s。、/／→;；])(?:ユーザー|あなた)[:：]\s*(.*)/.exec(card.nextAction);
    const noAction=action&&/^(?:なし|不要|-)$/.test(action[1].replace(/^[\s。．.]+|[\s。．.]+$/g,''));
    const report=liveUserReport({...card,draft:card.ledgerState===STATE.DRAFT,done:card.ledgerState===STATE.DONE});
    const allFound=text=>{
      const refs=[...text.matchAll(/ask\/(\d+)(?:\.md)?/g)].map(m=>+m[1]);
      return refs.length && refs.every(n=>asks.some(a=>a.number===n&&(a.answered||!a.stale)));
    };
    // 参照先が回答済み、または一覧に出ている問いなら、待ちの行を重ねない。
    const candidates=[];
    if(action&&!noAction)candidates.push({text:action[1],key:'task:'+card.id,since:ledgerTime(card.ledgerUpdatedRaw,now),source:'ledger'});
    if(report&&report.text!==action?.[1])candidates.push({text:report.text,key:'report:'+card.id,since:report.at,source:'report'});
    if(!candidates.length&&!noAction&&card.ledgerState===STATE.USER&&!pending.length&&!blocked.length)candidates.push({text:card.nextAction||'あなたの作業を待っています',key:'task:'+card.id,since:ledgerTime(card.ledgerUpdatedRaw,now),source:'ledger'});
    for(const {text,key,since,source} of candidates){
      if(allFound(text))continue;
      const kind=/ask\/\d+/.test(text)?TURN.ASK:/マージ|merge/i.test(text)?TURN.MERGE:TURN.MANUAL;
      add({...base,key,kind,summary:firstCharacters(text,LIMITS.summaryChars),since,sinceSource:since?source:null});
    }
  }
  for(const ask of cosAsks?.asks??[])if(!ask.answered){
    const target=cardForTarget(ask.body,cards);
    add({subject:ask.subject??target?.title,
      permission:null,ticket:target?.ticket??null,prs:target?.prs??[],key:`ask:${COS_TASK_ID}:${ask.file}`,label:`${COS_TASK_ID}-${ask.number}`,taskId:COS_TASK_ID,title:'CoS の確認',kind:TURN.ASK,merge:ask.merge,form:ask.form??'question',needsMac:ask.needsMac??false,paneOnly:ask.paneOnly??false,leadPaneId:cos?.paneId??null,askFile:ask.file,
      workspace:cos?{id:cos.workspaceId,number:cos.number}:null,canFocus:Boolean(cos),direct:false,paneId:null,
      question:ask.question,options:ask.options,deadline:ask.deadline??null,canAnswer:ask.canAnswer??false,
      openId:ask.openId??null,answerBlocked:ask.answerBlocked?.reason??null,
      summary:firstCharacters(ask.title||ask.question,LIMITS.summaryChars),since:ask.since,sinceSource:ask.since?'file':null,
    },ask.body);
  }
  return [...turns.values()].sort((a,b)=>(a.deadline===null)-(b.deadline===null) || (a.deadline&&b.deadline ? Date.parse(a.deadline)-Date.parse(b.deadline) : 0) || (a.since===null)-(b.since===null) || (Date.parse(a.since)-Date.parse(b.since) || 0) || a.key.localeCompare(b.key));
}
