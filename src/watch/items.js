import {slackRefIds} from '../parse/slack-ref.js';
import {COS_TASK_ID,SLACK_WATCH_TASK_ID,STATE,VALID_WORKSPACE} from '../contract.js';
import {parseReportLog} from '../parse/report-log.js';
import {askState,heartbeatAlive} from '../answer/state.js';

const clean=value=>String(value??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
export const reportKey=(id,report)=>`report:${id}:${report.seq}:${report.at}`;
const order=['ledger-error','ask','ask-error','report','relay','blocked','closed','answer'];

/** 現在の材料と確認済みキーから、CoSの処理を待つ項目を毎回全部計算する。
 * @param {{has(key:string):boolean}} [seen] 確認済みキーの集合（Map / Setなど）。
 */
export function items(snapshot,now,seen=new Set()) {
 const result=[];
 const add=(kind,key,fields,urgent=false)=>result.push({kind,key,...(urgent?{urgent:true}:{}),line:[kind,...fields.map(clean)].join('\t')});
 for(const error of snapshot.ledger?.errors??[])add('ledger-error',`ledger-error:-:${error.line}:${snapshot.ledger.mtime}`,['-',error.line,error.message]);
 for(const row of snapshot.rows) {
  const id=row.id,task=snapshot.tasks[id]??{};
  for(const ask of task.asks??[]) {
   if(ask.state==='waiting')add('ask',`ask:${id}:${ask.number}:${ask.protocol===2?ask.openId:ask.since}`,[id,ask.number,ask.protocol,ask.title]);
   else if(ask.state==='error')add('ask-error',`ask-error:${id}:${ask.number}:${clean(ask.error)}`,[id,ask.number,ask.error]);
  }
  if(task.report?.kind==='text') {
   const text=task.report.text.slice(0,task.report.text.lastIndexOf('\n')+1);
   const lines=text.split(/\r?\n/);while(lines.at(-1)==='')lines.pop();
   const parsed=parseReportLog(text),reports=parsed.value.filter(r=>r.state!=='note');
   const key=report=>reportKey(id,report);
   if(parsed.errors.some(e=>e.line===lines.length))add('report',`report:${id}:${lines.length}:unreadable`,[id,lines.length,'-','unreadable','報告を解釈できません']);
   else {
    let boundary=0;
    for(const report of reports)if(seen.has(key(report)))boundary=Math.max(boundary,report.seq);
    const pending=boundary?reports.filter(r=>r.seq>boundary):reports.slice(-1);
    for(const report of pending)if(['need-user','need-external','done'].includes(report.state)){
     const urgent=id===SLACK_WATCH_TASK_ID&&slackRefIds(report.text).some(ref=>snapshot.slackUrgent?.has(ref));
     add('report',key(report),[id,report.seq,report.request,report.state,report.text],urgent);
    }
   }
  }
  if(snapshot.herdr && row.ledgerStateRaw!==STATE.DRAFT && VALID_WORKSPACE.test(row.workspace??'')) {
   for(const agent of snapshot.herdr.agents)if(agent.agent_status==='blocked'&&row.workspace&&agent.workspace_id===row.workspace)add('blocked',`blocked:${id}:${agent.pane_id}:${agent.state_change_seq}`,[id,row.workspace,agent.pane_id,agent.state_change_seq]);
   if(!snapshot.herdr.workspacesPartial&&row.workspace&&!snapshot.herdr.workspaces.some(w=>w.workspace_id===row.workspace))add('closed',`closed:${id}:${row.workspace}`,[id,row.workspace]);
  }
  const working=row.workspace&&snapshot.herdr?.agents.some(a=>a.agent_status==='working'&&a.workspace_id===row.workspace&&(task.leadPane?a.pane_id===task.leadPane:a.name===id));
  for(const record of task.records??[])if(!working&&askState(record)==='answered'&&Number(now)-Date.parse(record.answer.at)>=45000)add('answer',`answer:${id}:${record.number}:${record.answer.answerId}`,[id,record.number,record.answer.answerId,heartbeatAlive(task.heartbeat,task.lead,now)?'alive':'none']);
 }
 const ids=new Set(snapshot.rows.map(row=>row.id));
 for(const {task,number,to,text,at} of snapshot.relays??[]){
  if(ids.has(task))add('relay',`relay:${task}:${number}:${at}`,[task,number,to.join(',')||'-',text]);
 }
 if(snapshot.cos) {
  const {pane,lead,records,heartbeat}=snapshot.cos;
  const working=snapshot.herdr?.agents.some(a=>a.pane_id===pane&&a.agent_status==='working');
  for(const record of records??[])if(!working&&askState(record)==='answered'&&Number(now)-Date.parse(record.answer.at)>=45000)add('answer',`answer:${COS_TASK_ID}:${record.number}:${record.answer.answerId}`,[COS_TASK_ID,record.number,record.answer.answerId,heartbeatAlive(heartbeat,lead,now)?'alive':'none']);
 }
 return result.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||a.key.localeCompare(b.key,'en',{numeric:true}));
}
