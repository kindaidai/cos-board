import {mkdir,lstat,chmod,unlink,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import {createOnce} from '../answer/store.js';
import {readSafe,listSafe} from '../io/read-sources.js';

export const BATCH_ID=/^[a-f0-9]{8}$/;
async function privateDirectory(path) {
 await mkdir(path,{recursive:true,mode:0o700});
 const info=await lstat(path);
 if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==process.getuid())throw new Error('見張りの保存先は所有する通常のディレクトリが必要です');
 await chmod(path,0o700);
}
// 同じ実体の CoS は同じ記録を使い、別の CoS とは確認済みの印を分ける。
export async function eventDirectory(stateDirectory,cosRoot,{home=homedir()}={}) {
 const realRoot=await realpath(cosRoot),defaultRoot=resolve(home,'develop','.cos');
 const legacy=join(stateDirectory,'events');
 if(resolve(cosRoot)===defaultRoot||realRoot===defaultRoot) {
  try {await lstat(legacy);return legacy;}catch(error){if(error.code!=='ENOENT')throw error;}
 }
 return join(stateDirectory,'events-'+createHash('sha256').update(realRoot).digest('hex').slice(0,8));
}
export async function createEventStore(stateDirectory,{cosRoot,home}={}) {
 const root=cosRoot?await eventDirectory(stateDirectory,cosRoot,{home}):join(stateDirectory,'events');
 await privateDirectory(stateDirectory);await privateDirectory(root);
 const cache=new Map();
 const names=async pattern=>{const list=await listSafe(root,[]);if(list.kind!=='list')throw new Error('見張りの記録を読めません');return list.names.filter(n=>pattern.test(n));};
 const signature=async name=>{try{const s=await lstat(join(root,name),{bigint:true});return `${s.ino}:${s.mtimeNs}:${s.size}:${s.mode}`;}catch(e){if(e.code==='ENOENT')return null;throw e;}};
 const validReceipt=r=>r&&BATCH_ID.test(r.id)&&Array.isArray(r.keys)&&r.keys.every(k=>typeof k==='string')&&Number.isFinite(Date.parse(r.seenAt));
 async function read(name) {
  const sig=await signature(name);if(sig===null){cache.delete(name);return null;}
  if(cache.get(name)?.sig===sig)return cache.get(name).value;
  const source=await readSafe(root,[],name);if(source.kind==='missing')return null;
  if(source.kind!=='text')throw new Error('見張りの記録を読めません');
  let value;try{value=JSON.parse(source.text);}catch{throw new Error('見張りの記録が壊れています');}
  if(value.version!==1||!BATCH_ID.test(value.id)||!Array.isArray(value.keys)||!value.keys.every(k=>typeof k==='string')||!Number.isFinite(Date.parse(value.emittedAt))||(value.receipts&&!value.receipts.every(validReceipt)))throw new Error('見張りの記録の形が不正です');
  if(await signature(name)===sig)cache.set(name,{sig,value});
  return value;
 }
 const remove=async name=>{await unlink(join(root,name)).catch(e=>{if(e.code!=='ENOENT')throw e;});cache.delete(name);};
 async function doneRecords(){return (await Promise.all((await names(/^done-[a-f0-9]{8}$/)).map(async name=>({name,value:await read(name)})))).filter(r=>r.value);}
 function receipts(records) {
  const union=new Map();
  for(const {value} of records)for(const r of value.receipts??[value]) {
   if(!validReceipt(r))throw new Error('確認時刻が不正です');
   const previous=union.get(r.id);
   union.set(r.id,previous?{...r,keys:[...new Set([...previous.keys,...r.keys])],seenAt:new Date(Math.max(Date.parse(previous.seenAt),Date.parse(r.seenAt))).toISOString()}:r);
  }
  return [...union.values()];
 }
 async function seenDetails() {
  const result=new Map();
  for(const r of receipts(await doneRecords()))for(const key of new Set(r.keys)){const old=result.get(key);result.set(key,{at:Math.max(old?.at??-Infinity,Date.parse(r.seenAt)),count:(old?.count??0)+1});}
  return result;
 }
 async function compactDone() {
  if((await names(/^done-[a-f0-9]{8}$/)).length<=200)return;
  const records=await doneRecords(),counts=new Map();
  for(const r of records)for(const id of new Set(r.value.keys.map(k=>k.split(':')[1])))counts.set(id,(counts.get(id)??0)+1);
  const selected=records.filter(r=>r.value.keys.some(k=>counts.get(k.split(':')[1])>200));
  if(selected.length<2)return;
  const combined=receipts(selected),keys=[...new Set(combined.flatMap(r=>r.keys))],at=Math.max(...combined.map(r=>Date.parse(r.seenAt)));
  // 元の控えIDも保存する。同時に集約したファイルが重なっても、回数を二重に数えない。
  for(;;){const id=randomBytes(4).toString('hex');if((await createOnce(root,`done-${id}`,{version:1,id,emittedAt:new Date(at).toISOString(),seenAt:new Date(at).toISOString(),keys,receipts:combined})).created)break;}
  await Promise.all(selected.map(r=>remove(r.name)));
 }
 async function batches(){return (await Promise.all((await names(/^batch-[a-f0-9]{8}\.json$/)).map(read))).filter(Boolean).sort((a,b)=>Date.parse(b.emittedAt)-Date.parse(a.emittedAt)||b.id.localeCompare(a.id));}
 return {
  async saveBatch(keys,now) {
   for(;;){const id=randomBytes(4).toString('hex'),batch={version:1,id,emittedAt:new Date(now).toISOString(),keys:[...keys]};if((await createOnce(root,`batch-${id}.json`,batch)).created)return batch;}
  },
  async markDone(id,now) {
   if(!BATCH_ID.test(id))throw new Error('控えのIDが不正です');
   if(await read(`done-${id}`))return {ok:true};
   const batch=await read(`batch-${id}.json`);
   if(!batch)return receipts(await doneRecords()).some(r=>r.id===id)?{ok:true}:{ok:false,reason:`控え ${id} がありません`};
   await createOnce(root,`done-${id}`,{...batch,seenAt:new Date(now).toISOString()});
   await remove(`batch-${id}.json`);await compactDone();return {ok:true};
  },
  listBatches:batches,
  readSeenDetails:seenDetails,
  async readSeen(){return new Map([...(await seenDetails())].map(([key,value])=>[key,value.at]));},
  async latest(){return (await batches())[0]??null;},
  async pruneBatches(){for(const b of (await batches()).slice(100))await remove(`batch-${b.id}.json`);},
  async pruneDone(ids){
   for(const {name,value} of await doneRecords())if(value.keys.every(key=>!ids.has(key.split(':')[1])))await remove(name);
   await compactDone();
  },
 };
}
