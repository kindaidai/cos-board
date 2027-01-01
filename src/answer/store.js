import {open,link,unlink} from 'node:fs/promises';
import {asyncFs} from '../io/fs-backend.js';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {readSafe,listSafe} from '../io/read-sources.js';
import {ANSWER,VALID_ID,VALID_OPEN_FILE,validateAnswerRecord} from '../contract.js';
import {askState} from './state.js';
export async function createOnce(directory,name,object,stopping) {
  const temp=join(directory,`.tmp-${process.pid}-${randomUUID()}`);
  try {
    const file=await open(temp,'wx',0o600);
    try {await file.writeFile(JSON.stringify(object)+'\n');await file.sync();}finally{await file.close();}
    if(stopping?.())return {created:false,stopped:true};
    try {await link(temp,join(directory,name));return {created:true};}
    catch(error){if(error.code==='EEXIST')return {created:false};throw error;}
  } finally {await unlink(temp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}
export async function checkWritable(cosRoot,id,{fs=asyncFs,uid=process.getuid()}={}) {
  if(!VALID_ID.test(id))throw new Error('タスク ID が不正です');
  let directory=resolve(cosRoot);
  for(const part of ['', 'tasks',id,'ask']) {
    directory=join(directory,part);
    const info=await fs.lstat(directory);
    if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid)throw new Error('所有する通常のディレクトリではありません: '+directory);
  }
  if(await fs.realpath(directory)!==join(await fs.realpath(cosRoot),'tasks',id,'ask'))throw new Error('ask の実体のパスが一致しません');
  return directory;
}
export function ambiguousNumber(names,number) {
  return names.some(name=>/^0\d+\.(?:md|(?:open|answer|ack|applied)\.json)$/.test(name)&&Number.parseInt(name)===number);
}
async function jsonRecord(root,id,name,kind,{fs=asyncFs,throwIOErrors=false}={}) {
  const source=await readSafe(root,['tasks',id,'ask'],name,{maxBytes:ANSWER.limits.bytes,throwIOErrors,fs});
  if(source.kind==='missing')return {value:null};
  if(source.kind!=='text')return {value:null,error:source.reason};
  try {const value=JSON.parse(source.text);return validateAnswerRecord(value,kind)?{value}:{value:null,error:name+': 記録の形が不正です'};}
  catch{return {value:null,error:name+': JSON を読めません'};}
}
// 解決済みだけを、inode・mtime・size が同じ間使い回す。CLI は cache を渡さない。
export function createRecordCache(){return new Map();}
async function signature(root,id,names,fs=asyncFs) {
  return Promise.all(names.map(async name=>{try {const s=await fs.lstat(join(root,'tasks',id,'ask',name),{bigint:true});return `${name}:${s.dev}:${s.ino}:${s.mtimeNs}:${s.size}:${s.mode}`;}catch{return name+':missing';}}));
}
export async function readAskRecords(cosRoot,id,{cache,fs=asyncFs,throwIOErrors=false}={}) {
  if(!VALID_ID.test(id))return [];
  let list;
  try {list=await listSafe(cosRoot,['tasks',id,'ask'],{throwIOErrors:true,fs});}
  catch(error){
    if(throwIOErrors)throw error;
    return Object.assign([],{errors:[String(error.message).replace(/[\r\n]+/g,' ')]});
  }
  if(list.kind!=='list'){
    if(list.kind==='missing')return [];
    if(throwIOErrors)throw new Error(list.reason);
    return Object.assign([],{errors:[list.reason]});
  }
  const records=[];const keys=new Set();
  for(const name of list.names.filter(n=>VALID_OPEN_FILE.test(n)).sort((a,b)=>parseInt(a)-parseInt(b))){
    const number=Number.parseInt(name),key=join(resolve(cosRoot),id,String(number));keys.add(key);
    const names=ANSWER.kinds.map(k=>`${number}.${k}.json`);
    const ambiguous=ambiguousNumber(list.names,number);
    const sig=cache ? JSON.stringify([ambiguous,...await signature(cosRoot,id,names,fs)]) : null;
    const cached=cache?.get(key);
    if(cached?.signature===sig){records.push(structuredClone(cached.record));continue;}
    const record={number,open:null,answer:null,ack:null,applied:null,error:null,ambiguous};
    // 新しい記録から読むと、読み取り途中の公開でも古い記録とのつながりを保てる。
    for(const kind of [...ANSWER.kinds].reverse()){
      const result=await jsonRecord(cosRoot,id,`${number}.${kind}.json`,kind,{throwIOErrors,fs});record[kind]=result.value;
      if(result.error)record.error??=result.error;
      if(result.value&&(result.value.task!==id||result.value.ask!==number))record.error??='記録とパスが一致しません';
    }
    if(!record.open)record.error??='open の記録がありません';
    for(const kind of ['answer','ack','applied'])if(record[kind]&&record[kind].openId!==record.open?.openId)record.error??='openId が一致しません';
    if(record.ack&&(!record.answer||record.ack.answerId!==record.answer.answerId))record.error??='ack と answer がつながりません';
    if(record.applied&&(!record.ack||record.applied.answerId!==record.answer?.answerId))record.error??='applied と ack がつながりません';
    if(record.answer&&record.open){const option=record.open.options.find(o=>o.id===record.answer.choice);if(record.answer.choice===null ? record.answer.choiceText!=='' : !option||option.text!==record.answer.choiceText)record.error??='答えの選択肢が一致しません';}
    const state=askState(record);
    if(cache){if(['applied','withdrawn'].includes(state))cache.set(key,{signature:sig,record:structuredClone(record)});else cache.delete(key);}
    records.push(record);
  }
  if(cache){const prefix=join(resolve(cosRoot),id)+'/';for(const key of cache.keys())if(key.startsWith(prefix)&&!keys.has(key))cache.delete(key);}
  return records;
}
export async function readHeartbeat(cosRoot,id,{fs=asyncFs,throwIOErrors=false}={}) {
  if(!VALID_ID.test(id))return null;
  const heartbeat=(await jsonRecord(cosRoot,id,'wait.json','wait',{throwIOErrors,fs})).value;
  return heartbeat?.task===id?heartbeat:null;
}
