import {readRelays} from '../io/relay.js';
import {parseCosState} from '../parse/cos-state.js';
import {createHash} from 'node:crypto';
import {readSafe,listSafe,readSlackFeed} from '../io/read-sources.js';
import {parseLedger} from '../parse/ledger.js';
import {parseHerdr} from '../parse/herdr.js';
import {parseTaskState} from '../parse/task-state.js';
import {parseReportLog} from '../parse/report-log.js';
import {readAskRecords,readHeartbeat} from '../answer/store.js';
import {taskAsks} from '../judge/task-asks.js';
import {COS_TASK_ID,VALID_ASK_FILE,LIMITS} from '../contract.js';

export async function readSnapshot({cosRoot,herdr,recordCache,relayCache,slackFeedCache}) {
 const ledger=await readSafe(cosRoot,[],'ledger.md');
 if(ledger.kind!=='text')return {ledger:{ok:false,missing:ledger.kind==='missing',reason:'台帳がありません、または読めません'},rows:[],relays:[],tasks:{},herdr:null};
 const parsed=parseLedger(ledger.text);
 if(!parsed.value)return {ledger:{ok:false,reason:'台帳を解釈できません'},rows:[],relays:[],tasks:{},herdr:null};
 const rows=parsed.value.rows,tasks=Object.create(null);
 const commands=Promise.all(['workspace','agent'].map(async kind=>{
  const response=await herdr.list(kind);
  if(!response.ok)return {errors:[{message:response.reason}]};
  return parseHerdr(response.stdout,kind==='workspace'?'workspaces':'agents');
 }));
 await Promise.all(rows.map(async row=>{
  const dir=['tasks',row.id];
  const [state,report,brief,lead,records,heartbeat,list]=await Promise.all([
   readSafe(cosRoot,dir,'state.md'),readSafe(cosRoot,dir,'report.log'),readSafe(cosRoot,dir,'brief.md',{maxBytes:LIMITS.briefBytes}),readSafe(cosRoot,dir,'lead'),
   readAskRecords(cosRoot,row.id,{cache:recordCache}),readHeartbeat(cosRoot,row.id),listSafe(cosRoot,[...dir,'ask']),
  ]);
  let asks=list;
  if(list.kind==='list') {
   const names=new Set(list.names.filter(n=>VALID_ASK_FILE.test(n)));for(const r of records)names.add(`${r.number}.md`);
   const files=await Promise.all([...names].map(async name=>{const source=await readSafe(cosRoot,[...dir,'ask'],name,{maxBytes:LIMITS.askBytes});return {name,source,sha256:source.kind==='text'?createHash('sha256').update(source.text).digest('hex'):null};}));
   asks={kind:'list',files};
  }
  const parsedState=state.kind==='text'?parseTaskState(state.text).value:null;
  const reports=report.kind==='text'?parseReportLog(report.text).value:[];
  tasks[row.id]={leadPane:parsedState?.lead?.pane??null,asks:taskAsks({asks,brief,state:parsedState,records,currentRequest:null,report:null,reports}).asks,records,heartbeat,report,lead:lead.kind==='text'?lead.text.split(/\r?\n/)[0].trim():null};
 }));
 let cos;
 if(!rows.some(row=>row.id===COS_TASK_ID)) {
  const directory=await listSafe(cosRoot,['tasks',COS_TASK_ID]);
  if(directory.kind!=='missing') {
   const [state,lead,records,heartbeat]=await Promise.all([
    readSafe(cosRoot,[],'cos.state'),readSafe(cosRoot,['tasks',COS_TASK_ID],'lead'),
    readAskRecords(cosRoot,COS_TASK_ID,{cache:recordCache}),readHeartbeat(cosRoot,COS_TASK_ID),
   ]);
   cos={pane:state.kind==='text'?parseCosState(state.text).value:null,lead:lead.kind==='text'?lead.text.split(/\r?\n/)[0].trim():null,records,heartbeat};
  }
 }
 const [workspaces,agents]=await commands,errors=[...workspaces.errors,...agents.errors];
 const relays=await readRelays(cosRoot,{cache:relayCache,verifyClosed:false}).then(r=>r.items,()=>[]);
 const feed=await readSlackFeed(cosRoot,{cache:slackFeedCache});
 const slackUrgent=new Set(feed.kind==='list'?feed.records.filter(r=>['me','group'].includes(r.needs)).map(r=>r.id):[]);
 return {slackUrgent,relays,ledger:{ok:true,errors:parsed.errors,mtime:ledger.mtime},rows,tasks,...(cos?{cos}:{}),herdr:errors.length?null:{workspaces:workspaces.value,agents:agents.value,workspacesPartial:workspaces.dropped>0,agentsPartial:agents.dropped>0},herdrError:errors.map(e=>e.message).join(' / ')};
}
