import {mkdir,lstat,readdir,readFile,open,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createOnce} from '../answer/store.js';
import {paneResendable} from '../answer/pane-send.js';
import {VALID_ID} from '../contract.js';

const filename=/^(.+)\.([1-9]\d{0,3})\.([a-f0-9-]{36})(?:\.r([2-9]|[1-9]\d{1,3}))?\.json$/;
const keyOf=e=>`${e.taskId}:${e.ask}:${e.openId}`;
function parseName(name){
 const m=filename.exec(name);
 return m&&VALID_ID.test(m[1])?{taskId:m[1],ask:+m[2],openId:m[3],round:Number(m[4]??1)}:null;
}
function nameOf(e){
 const name=`${e.taskId}.${e.ask}.${e.openId}${e.round===1?'':'.r'+e.round}.json`;
 const id=parseName(name);
 if(!id||id.round!==e.round||keyOf(id)!==keyOf(e))throw Error('送信記録の識別子が不正です');
 return name;
}
const released=e=>'.'+nameOf(e)+'.released';
export async function createPaneSendLedger({directory,uid=process.getuid(),log=()=>{}}){
 const entries=new Map();
 async function read(name,id){
  try{
   const path=join(directory,name),info=await lstat(path);
   if(!info.isFile()||info.isSymbolicLink()||info.uid!==uid)return null;
   const e=JSON.parse(await readFile(path,'utf8'));
   if(e.taskId!==id.taskId||e.ask!==id.ask||e.openId!==id.openId||
      (e.round===undefined?1:e.round)!==id.round||!['sent','unknown'].includes(e.state)||
      typeof e.at!=='string'||Number.isNaN(Date.parse(e.at)))return null;
   if(Object.hasOwn(e,'choice')&&(!(e.choice===null||Number.isInteger(e.choice))||typeof e.textSha256!=='string'||!/^[a-f0-9]{64}$/.test(e.textSha256)))return null;
   return {...e,round:id.round};
  }catch{return null;}
 }
 async function history(id,previous){
  const {taskId,ask,openId}=id;
  const sentHashes=[];
  const unknown=()=>({taskId,ask,openId,round:Math.max(id.round,previous?.round??1),
   state:'unknown',moved:null,at:previous?.at??new Date().toISOString(),sentHashes});
  if(previous&&id.round<previous.round){
   // Only an explicit release of the observed claim permits going back.
   // Legacy single-shot sends remain terminal, including after deletion.
   if(previous.round===1&&!Object.hasOwn(previous,'choice')){
    if(previous.state==='sent')return previous;
    if(previous.version===1)return null;
   }
   if(previous.state!=='unknown'||!previous.claimId||id.round!==previous.round-1)return unknown();
   const receipt=await read(released(previous),previous);
   if(receipt?.claimId!==previous.claimId||receipt.state!=='unknown')return unknown();
  }
  let latest=null;
  for(let round=1;round<=id.round;round++){
   const part={taskId,ask,openId,round};
   latest=await read(nameOf(part),part);
   if(!latest||(round<id.round&&!paneResendable(latest)))return unknown();
   if(latest.state==='sent'&&latest.textSha256)sentHashes.push(latest.textSha256);
  }
  return latest&&{...latest,sentHashes};
 }
 // POST does not carry openId. Refresh all matching openings before building the board.
 async function reload(target){
  const matches=e=>!target||(e.taskId===target.taskId&&e.ask===target.ask&&(!target.openId||e.openId===target.openId));
  const previous=new Map(),latest=new Map();
  for(const [key,e] of entries)if(matches(e)){
   previous.set(key,e);latest.set(key,{...e,round:0});
  }
  for(const name of await readdir(directory)){
   const id=parseName(name);
   if(!id||!matches(id))continue;
   const key=keyOf(id);
   if((latest.get(key)?.round??0)<id.round)latest.set(key,id);
  }
  for(const [key,id] of latest){
   const old=previous.get(key),entry=await history(id,old);
   if(entries.get(key)!==old)continue;
   if(entry)entries.set(key,entry);else entries.delete(key);
  }
  if(target?.openId)return entries.get(keyOf(target))??null;
 }
 try{
  await mkdir(directory,{recursive:true,mode:0o700});const info=await lstat(directory);
  if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid||(info.mode&0o077))throw Error();
  await reload();
 }catch{log('送信を無効にしました: 送信記録の置き場を安全に使用できません');return null;}
 return {
  entries:()=>new Map([...entries].map(([k,v])=>[k,{...v,sentHashes:[...v.sentHashes]}])),
  reload,
  async claim(input){
   const {taskId,ask,openId,paneId,workspaceId,textSha256,at,round=1}=input;
   const e={taskId,ask,openId,paneId,workspaceId,textSha256,at,round,version:1,state:'unknown',moved:null};
   if(Object.hasOwn(input,'choice'))e.choice=input.choice;
   const key=keyOf(e),old=entries.get(key);
   if(round===1&&old)return {created:false,entry:old};
   if(round>1&&(old?.round!==round-1||!paneResendable(old)))return {created:false,entry:old};
   if(round>1||Object.hasOwn(e,'choice'))e.claimId=randomUUID();
   const {created}=await createOnce(directory,nameOf(e),e);
   if(!created)return {created,entry:await reload(e)};
   const entry={...e,sentHashes:old?.sentHashes??[]};
   entries.set(key,entry);
   return {created,entry};
  },
  async settle(key,{moved}){
   const old=entries.get(key);if(!old)return;
   const {sentHashes,...record}=old;
   const e={...record,state:'sent',moved},temp=join(directory,`.tmp-${randomUUID()}`);
   try{
    const f=await open(temp,'wx',0o600);
    try{await f.writeFile(JSON.stringify(e)+'\n');await f.sync();}finally{await f.close();}
    await rename(temp,join(directory,nameOf(e)));
    entries.set(key,{...e,sentHashes:e.textSha256?[...sentHashes,e.textSha256]:sentHashes});
   }catch{/* Keep the durable unknown claim. */}finally{await unlink(temp).catch(()=>{});}
  },
  async release(key){
   const e=entries.get(key);if(!e)return;
   try{
    const path=join(directory,nameOf(e));
    if(e.claimId){
     // Atomic removal with proof for another ledger that saw this exact claim.
     await rename(path,join(directory,released(e)));
     await reload(e);
    }else{await unlink(path);entries.delete(key);}
   }catch{/* Keep unknown on failure. */}
  },
 };
}
