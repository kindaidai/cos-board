import {mkdir,open,rename,unlink,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {readSafe,listSafe} from '../io/read-sources.js';
import {parseLedger} from '../parse/ledger.js';
import {parseReportLog} from '../parse/report-log.js';
import {WAITS} from '../contract.js';
import {foldLog,applyEvent} from './log.js';

export async function read(root,dirs,name,fallback){
  const result=await readSafe(root,dirs,name);
  if(result.kind==='text')return result.text;
  if(result.kind==='missing' && fallback!==undefined)return fallback;
  throw Error(name+' を読めません');
}
export async function json(root,name){
  const text=await read(root,['waits'],name+'.json','{}');
  try{return JSON.parse(text);}
  catch{throw Error(name+' を読めません');}
}
async function directory(root){
  const dir=join(root,'waits');
  await mkdir(dir,{recursive:true,mode:0o700});
  if(!(await lstat(dir)).isDirectory())throw Error('waits が不正です');
  return dir;
}
export async function save(root,name,value){
  const dir=await directory(root),temp=join(dir,'.'+randomUUID());
  const file=await open(temp,'wx',0o600);
  try{
    try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync();}
    finally{await file.close();}
    await rename(temp,join(dir,name+'.json'));
  }finally{await unlink(temp).catch(()=>{});}
}

function dead(pid){
  if(!Number.isInteger(pid)||pid<=0)return false;
  try{process.kill(pid,0);return false;}
  catch(e){return e.code==='ESRCH';}
}
export async function locked(root,name,ttl,now,action){
  const path=join(await directory(root),name+'.lock');
  let file;
  try{file=await open(path,'wx',0o600);}
  catch(e){
    if(e.code!=='EEXIST')throw e;
    const info=await lstat(path);
    let lock;
    try{lock=JSON.parse(await read(root,['waits'],name+'.lock'));}catch{}
    if(now-(lock?.started??info.mtimeMs)<=ttl && !dead(lock?.pid))return null;
    await unlink(path);
    file=await open(path,'wx',0o600);
  }
  try{
    await file.writeFile(JSON.stringify({pid:process.pid,started:now}));
    return await action();
  }finally{
    const info=await file.stat();
    await file.close();
    if((await lstat(path).catch(()=>null))?.ino===info.ino)await unlink(path);
  }
}

export async function load(root,{write=false,details=true}={}){
  const config=await json(root,'config'),limits={...WAITS,...config.limits};
  if(config.v!=null && config.v!==1)throw Error('設定の版が不正です');
  for(const key of Object.keys(WAITS)){
    if(!Number.isSafeInteger(limits[key]) || limits[key]<0)throw Error('limits が不正です');
  }
  const text=await read(root,['waits'],'log.jsonl',write?'':undefined);
  const log=foldLog(text);
  const ledger=parseLedger(await read(root,[],'ledger.md'));
  if(!ledger.value || ledger.errors.length)throw Error('ledger.md が不正です');
  const tasks=ledger.value.rows.filter(t=>t.ledgerStateRaw!=='完了');
  const unreadable=new Set();
  if(details)await Promise.all(tasks.map(async t=>{
    const dir=['tasks',t.id];
    const [report,brief]=await Promise.all(['report.log','brief.md'].map(name=>readSafe(root,dir,name)));
    if(report.kind==='error' || brief.kind==='error'){
      unreadable.add(t.id);
      t.reports=[];
      t.brief='';
      return;
    }
    t.reports=parseReportLog(report.text??'').value;
    t.brief=brief.text??'';
  }));
  const unreadableTasks=tasks.filter(t=>unreadable.has(t.id)).map(t=>t.id);
  return {config,limits,log,tasks,text,unreadableTasks};
}

export async function append(root,now,build){
  const result=await locked(root,'log',10000,now,async()=>{
    const data=await load(root,{write:true,details:false});
    if(data.log.errors.length)throw Error('waits-log L'+data.log.errors[0]);
    const events=await build(data);
    if(!events.length)return {code:1,stdout:''};
    for(const e of events)applyEvent(data.log,e,data.limits);
    const file=await open(join(root,'waits','log.jsonl'),
      constants.O_APPEND|constants.O_WRONLY|constants.O_CREAT|constants.O_NOFOLLOW,0o600);
    try{
      let prefix=data.text && !data.text.endsWith('\n')?'\n':'';
      for(const e of events){
        const bytes=Buffer.from(prefix+JSON.stringify(e)+'\n');
        if((await file.write(bytes)).bytesWritten!==bytes.length)throw Error('追記に失敗しました');
        prefix='';
      }
    }finally{await file.close();}
    const e=events.at(-1);
    return {code:0,stdout:(e.id??e.task)+'\n'};
  });
  if(!result)throw Error('台帳を更新中です');
  return result;
}

const baseId=name=>name.replace(/-\d+$/,'');
const archive=['archive','tasks'];
async function folders(root){
  const list=await listSafe(root,archive);
  if(list.kind==='error')throw Error('archive を読めません');
  return (list.names??[]).filter(name=>/^[A-Za-z0-9][\w.-]*$/.test(name));
}
function reports(text){
  const parsed=parseReportLog(text);
  if(parsed.errors.length || !parsed.value.length)throw Error('report.log を読めません');
  return parsed.value;
}
export async function sealTask(root,id,tasks){
  const row=tasks.find(t=>t.id===id);
  let text=await read(root,['tasks',id],'report.log',null);
  if(text===null && !row){
    const names=(await folders(root)).filter(name=>name===id || baseId(name)===id);
    const name=names.includes(id)?id:names.length===1?names[0]:null;
    if(name)text=await read(root,[...archive,name],'report.log');
  }
  return {id,prs:row?.prs??[],reports:reports(text??'')};
}
export async function unregistered(root,{config,log}){
  if(!config.gateSince)return [];
  const rows=[],unreadable=[];
  for(const name of await folders(root)){
    let stat;
    try{stat=await lstat(join(root,...archive,name));}
    catch(error){
      if(error.code!=='ENOENT')unreadable.push(name);
      continue;
    }
    if(!stat.isDirectory() || stat.ctimeMs<=Date.parse(config.gateSince))continue;
    const report=await readSafe(root,[...archive,name],'report.log');
    if(report.kind==='error'){
      unreadable.push(name);
      continue;
    }
    const first=Date.parse(parseReportLog(report.text??'').value[0]?.at);
    const ids=[name,baseId(name)];
    if(ids.some(id=>log.seals.get(id)>first))continue;
    rows.push({kind:'wait-unregistered',id:baseId(name),time:stat.ctimeMs,
      message:'archive/tasks/'+name+' の待ちを確認して seal してください'});
  }
  if(unreadable.length)rows.push({kind:'check-error',id:'waits-archive',
    message:'読めない保存先 '+unreadable.length+' 件: '+unreadable.slice(0,5).join(' ')});
  return rows;
}
