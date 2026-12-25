import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,lstat,readdir,readFile,rename,unlink} from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {promisify} from 'node:util';
import {createOnce} from '../answer/store.js';
import {LIMITS,VALID_ID,VALID_PANE,VALID_UUID} from '../contract.js';

export function paneQueueDirectory(stateDir,{cosRoot}){
 const hash=createHash('sha256').update(resolve(cosRoot)).digest('hex');
 return join(stateDir,'pane-send-queue-'+hash.slice(0,16));
}
const keyOf=e=>`${e.taskId}:${e.ask}:${e.openId}`;
const nameOf=e=>`${e.taskId}.${e.ask}.${e.openId}.json`;
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function valid(e){
 return e?.version===1&&Object.keys(e).length===13&&typeof e.queueId==='string'&&VALID_UUID.test(e.queueId)&&typeof e.taskId==='string'&&VALID_ID.test(e.taskId)&&e.taskId!=='cos'
  &&Number.isInteger(e.ask)&&e.ask>=1&&e.ask<=9999&&typeof e.openId==='string'&&VALID_UUID.test(e.openId)
  &&hash(e.token)&&hash(e.textSha256)&&typeof e.paneId==='string'&&VALID_PANE.test(e.paneId)
  &&(e.choice===null||Number.isInteger(e.choice))&&typeof e.note==='string'&&[...e.note].length<=2000
  &&['local','remote'].includes(e.via)&&typeof e.at==='string'&&typeof e.expiresAt==='string'
  &&Date.parse(e.expiresAt)-Date.parse(e.at)===LIMITS.paneQueueTtlMs;
}
const command=async pid=>(await promisify(execFile)('ps',['-p',String(pid),'-o','command='])).stdout;
async function alive(pid,ps){
 if(!Number.isSafeInteger(pid)||pid<=0||pid>2147483647)return false;
 if(pid===process.pid&&ps===command)return true;
 try{process.kill(pid,0);}catch(error){return error.code!=='ESRCH';}
 try{return (await ps(pid)).includes('cos-board');}catch{return true;}
}
async function acquire(path,ps){
 const take=()=>writeFileSync(path,String(process.pid),{flag:'wx',mode:0o600});
 try{take();return true;}catch(error){if(error.code!=='EEXIST')throw error;}
 const info=await lstat(path);
 if(!info.isFile())throw Error();
 const original=await readFile(path,'utf8');
 if(await alive(Number(original),ps))return false;
 // Serialize stale-owner replacement. A crash during recovery leaves a PID
 // file that can itself be reclaimed by the next startup.
 const recovery=path+'.reclaim';
 if(!await acquire(recovery,command))return false;
 try{
  if((await lstat(path)).ino!==info.ino||await readFile(path,'utf8')!==original)return false;
  await unlink(path);take();return true;
 }finally{await unlink(recovery);}
}

export function sentMismatch(entry,record){
 return record.textSha256!=null&&record.textSha256!==entry.textSha256;
}

export async function createPaneSendQueue({directory,uid=process.getuid(),log=()=>{},now=Date.now,ps=command,onBusy,ledger,onSentMismatch=()=>{},onUnknown=()=>{},onExpired=()=>{}}){
 const owner=join(directory,'owner'),entries=new Map();
 let owned=false,closing;
 const active=new Set();
 async function mutate(work){
  if(closing||!owned)throw Object.assign(Error('予約を終了しています'),{code:'queue_stopping'});
  const pending=work();
  active.add(pending);
  try{return await pending;}finally{active.delete(pending);}
 }
 function close(){
  return closing??=Promise.allSettled(active).then(async()=>{
   if(owned){await unlink(owner);owned=false;}
  });
 }
 async function overwrite(entry){
  const temp='.tmp-'+randomUUID();
  if(!(await createOnce(directory,temp,entry)).created)throw Error();
  try{await rename(join(directory,temp),join(directory,nameOf(entry)));}
  catch(error){await unlink(join(directory,temp)).catch(()=>{});throw error;}
 }
 try{
  await mkdir(directory,{recursive:true,mode:0o700});
  const info=await lstat(directory);
  if(!info.isDirectory()||info.uid!==uid||(info.mode&0o077))throw Error();
  try{owned=await acquire(owner,ps);}
  catch(error){if(!['ENOENT','EEXIST'].includes(error.code))throw error;}
  if(!owned&&onBusy){onBusy();return null;}
  if(!owned)throw Error();
  let discarded=0;
  for(const name of await readdir(directory)){
   if(!name.startsWith('.tmp-')&&!name.endsWith('.json'))continue;
   const path=join(directory,name),file=await lstat(path);
   if(!file.isFile())throw Error();
   let entry;
   if(!name.startsWith('.tmp-')&&file.uid===uid&&!(file.mode&0o077)){
    const raw=await readFile(path,'utf8');
    try{entry=JSON.parse(raw);}catch{/* Remove malformed entries below. */}
   }
   const legacy=entry?.version===1&&!Object.hasOwn(entry,'queueId');
   if(legacy)entry.queueId=randomUUID();
   if(!valid(entry)||name!==nameOf(entry)){
    await unlink(path);
    if(!name.startsWith('.tmp-'))discarded++;
    continue;
   }
   const record=await ledger?.reload(entry);
   if(record?.state==='sent'){
    await unlink(path);
    if(sentMismatch(entry,record))await onSentMismatch(entry);
    continue;
   }
   if(record?.state==='unknown'&&now()-Date.parse(record.at)>LIMITS.paneClaimGraceMs){
    await unlink(path);await onUnknown(entry);continue;
   }
   if(!record&&Date.parse(entry.expiresAt)<=now()){
    await unlink(path);
    await onExpired(entry);
    continue;
   }
   if(legacy)await overwrite(entry);
   entries.set(keyOf(entry),Object.freeze(entry));
  }
  if(discarded)log(`不正な予約ファイルを ${discarded}件削除しました`);
 }catch{
  await close().catch(()=>{});
  log('予約を無効にしました。置き場を安全に使用できないか別のサーバーが所有しています');
  return null;
 }
 return {
  close,entries:()=>new Map(entries),get stopping(){return !!closing;},
  add:(entry,previous)=>mutate(async()=>{
   if(!valid(entry))throw Error('予約が不正です');
   const key=keyOf(entry);
   if(entries.get(key)!==previous)return {created:false};
   if(previous)await overwrite(entry);
   else if(!(await createOnce(directory,nameOf(entry),entry)).created)return {created:false};
   entries.set(key,Object.freeze({...entry}));
   return {created:true};
  }),
  hold(key){const entry=entries.get(key);if(entry&&!entry.held)entries.set(key,Object.freeze({...entry,held:true}));},
  remove:(key,claim)=>mutate(async()=>{
   const entry=entries.get(key);if(!entry)return;
   if(claim&&!await claim())return;
   try{await unlink(join(directory,nameOf(entry)));}catch(error){if(error.code!=='ENOENT')throw error;}
   entries.delete(key);
  })
 };
}
