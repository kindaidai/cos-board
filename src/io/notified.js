import {mkdir,lstat,open,rename,unlink} from 'node:fs/promises';import {constants} from 'node:fs';import {join} from 'node:path';import {randomUUID} from 'node:crypto';
import {isTimestamp} from '../contract.js';
const validKey=key=>typeof key==='string'&&key.length>0&&key.length<=4096&&!/[\x00-\x1f\x7f-\x9f]/.test(key);
/** @returns {Promise<import('../contract.js').NotifiedStore|null>} */
export async function createNotified({directory,port,uid=process.getuid(),log=console.error}){
 let entries=new Map(),pending=Promise.resolve(),warned=false;
 const warn=()=>{if(!warned){warned=true;try{log('通知済みの記録を使えません。メモリだけで通知します');}catch{}}};
 const safe=async()=>{const info=await lstat(directory);if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid)throw Error('状態ディレクトリを安全に使用できません');return info;};
 const trim=map=>new Map([...map].filter(([key])=>!key.startsWith('alive:')).sort((a,b)=>Date.parse(a[1])-Date.parse(b[1])||a[0].localeCompare(b[0],'en')).slice(-500));
 try{
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('ポートが不正です');
  try{await safe();}catch(error){if(error.code!=='ENOENT')throw error;}
  const path=join(directory,`notified-${port}.json`);let file;
  try{
   const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.uid!==uid)throw Error('通常の通知記録ではありません');
   file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const opened=await file.stat();if(!opened.isFile()||opened.uid!==uid||opened.dev!==info.dev||opened.ino!==info.ino)throw Error('通知記録が差し替わりました');
   if(opened.size>1048576)throw Error('大きすぎる記録');const buffer=Buffer.alloc(1048577),{bytesRead}=await file.read(buffer,0,buffer.length,0);if(bytesRead>1048576)throw Error('大きすぎる記録');
   let data;try{data=JSON.parse(buffer.subarray(0,bytesRead).toString('utf8'));}catch{warn();data=null;}
   if(data===null)warn();
   else{if(data?.version!==1||!data.keys||typeof data.keys!=='object'||Array.isArray(data.keys)||Object.entries(data.keys).some(([key,at])=>!validKey(key)||!isTimestamp(at))){warn();}else entries=trim(new Map(Object.entries(data.keys)));}
  }catch(error){if(error.code!=='ENOENT')throw error;}finally{await file?.close();}
  async function save(next){
   if([...next].some(([key,at])=>!validKey(key)||!isTimestamp(at)))throw Error('通知記録の形が不正です');
   const limited=trim(next);await mkdir(directory,{recursive:true,mode:0o700});const info=await safe(),temp=join(directory,`.notified-${port}-${randomUUID()}`);
   try{
    const file=await open(temp,'wx',0o600);try{await file.writeFile(JSON.stringify({version:1,keys:Object.fromEntries(limited)})+'\n');await file.sync();}finally{await file.close();}
    const current=await safe();if(current.dev!==info.dev||current.ino!==info.ino)throw Error('状態ディレクトリが差し替わりました');await rename(temp,path);entries=limited;
   }finally{await unlink(temp).catch(()=>{});}
  }
  return {entries:()=>new Map(entries),save(keys){const next=new Map(keys),result=pending.then(()=>save(next));pending=result.catch(()=>{});return result;}};
 }catch{warn();return null;}
}
