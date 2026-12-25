import {mkdir,lstat,readdir,readFile,open,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';import {randomUUID} from 'node:crypto';
import {createOnce} from '../answer/store.js';import {VALID_ID} from '../contract.js';
const filename=/^(.+)\.([1-9]\d{0,3})\.([a-f0-9-]{36})\.json$/;
const keyOf=e=>`${e.taskId}:${e.ask}:${e.openId}`;
export async function createPaneSendLedger({directory,uid=process.getuid(),log=()=>{}}){
 const entries=new Map();
 const parseName=name=>{const m=filename.exec(name);return m&&VALID_ID.test(m[1])?{taskId:m[1],ask:+m[2],openId:m[3]}:null;};
 const nameOf=e=>{const name=`${e.taskId}.${e.ask}.${e.openId}.json`;if(!parseName(name))throw Error('送信記録の識別子が不正です');return name;};
 async function read(name,allowMissing=false){
  const identity=parseName(name);if(!identity)return null;
  const fallback={...identity,state:'unknown',moved:null,at:entries.get(keyOf(identity))?.at??new Date().toISOString()};
  try{const info=await lstat(join(directory,name));if(!info.isFile()||info.isSymbolicLink()||info.uid!==uid)return fallback;const e=JSON.parse(await readFile(join(directory,name),'utf8'));return keyOf(e)===keyOf(identity)&&['sent','unknown'].includes(e.state)&&typeof e.at==='string'&&!Number.isNaN(Date.parse(e.at))?e:fallback;}catch(error){return allowMissing&&error.code==='ENOENT'?null:fallback;}
 }
 try{
  await mkdir(directory,{recursive:true,mode:0o700});const info=await lstat(directory);
  if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid||(info.mode&0o077))throw Error();
  for(const name of await readdir(directory)){const entry=await read(name);if(entry)entries.set(keyOf(entry),entry);}
 }catch{log('送信を無効にしました: 送信記録の置き場を安全に使用できません');return null;}
 return {
  entries:()=>new Map([...entries].map(([k,v])=>[k,{...v}])),
  async reload(identity){
   const key=keyOf(identity),previous=entries.get(key);
   if(previous?.state==='sent')return previous;
   const entry=await read(nameOf(identity),true);
   if(entries.get(key)!==previous)return entries.get(key);
   if(entry)entries.set(key,entry);else entries.delete(key);
   return entry;
  },
  async claim(input){const e={...input,version:1,state:'unknown',moved:null};const name=nameOf(e),key=keyOf(e);const {created}=await createOnce(directory,name,e);const entry=created?e:await read(name);entries.set(key,entry);return {created,entry};},
  async settle(key,{moved}){const old=entries.get(key);if(!old)return;const e={...old,state:'sent',moved},temp=join(directory,`.tmp-${randomUUID()}`);try{const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify(e)+'\n');await f.sync();}finally{await f.close();}await rename(temp,join(directory,nameOf(e)));entries.set(key,e);}catch{/* Keep the durable unknown claim. */}finally{await unlink(temp).catch(()=>{});}},
  async release(key){const e=entries.get(key);if(!e)return;try{await unlink(join(directory,nameOf(e)));entries.delete(key);}catch{/* Keep unknown on failure. */}},
 };
}
