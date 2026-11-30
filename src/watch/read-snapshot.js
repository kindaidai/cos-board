import {createHash} from 'node:crypto';
import {readSafe,listSafe} from '../io/read-sources.js';
import {parseLedger} from '../parse/ledger.js';
import {parseHerdr} from '../parse/herdr.js';
import {parseTaskState} from '../parse/task-state.js';
import {readAskRecords,readHeartbeat} from '../answer/store.js';
import {taskAsks} from '../judge/task-asks.js';
import {VALID_ASK_FILE,LIMITS} from '../contract.js';

export async function readSnapshot({cosRoot,herdr,recordCache}) {
 const ledger=await readSafe(cosRoot,[],'ledger.md');
 if(ledger.kind!=='text')return {ledger:{ok:false,missing:ledger.kind==='missing',reason:'台帳がありません、または読めません'},rows:[],tasks:{},herdr:null};
 const parsed=parseLedger(ledger.text);
 if(!parsed.value||parsed.errors.length)return {ledger:{ok:false,reason:'台帳を解釈できません'},rows:[],tasks:{},herdr:null};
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
  tasks[row.id]={leadPane:parsedState?.lead?.pane??null,asks:taskAsks({asks,brief,state:parsedState,records,currentRequest:null,report:null}).asks,records,heartbeat,report,lead:lead.kind==='text'?lead.text.split(/\r?\n/)[0].trim():null};
 }));
 const [workspaces,agents]=await commands,errors=[...workspaces.errors,...agents.errors];
 return {ledger:{ok:true},rows,tasks,herdr:errors.length?null:{workspaces:workspaces.value,agents:agents.value},herdrError:errors.map(e=>e.message).join(' / ')};
}
