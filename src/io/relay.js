import {mkdir,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {RELAY,VALID_ID,VALID_RELAY_FILE,VALID_RELAY_CLOSED_FILE,validateRelay} from '../contract.js';
import {createOnce} from '../answer/store.js';
import {listSafe,readSafe} from './read-sources.js';

async function index(root){
 const list=await listSafe(root,['relay']);
 if(list.kind==='error')throw Error(list.reason);
 const groups=new Map(),unreadable=[];
 for(const name of (list.names??[]).sort()){
  if(name.startsWith('.tmp-'))continue;
  const closed=VALID_RELAY_CLOSED_FILE.exec(name);
  const match=closed??VALID_RELAY_FILE.exec(name);
  if(!match||!VALID_ID.test(match[1])){unreadable.push(name);continue;}
  const [,task,n]=match,key=task+'.'+n;
  if(!groups.has(key))groups.set(key,{task,number:Number(n),closed:[]});
  const group=groups.get(key);
  if(closed)group.closed.push(name);
  else group.open=name;
 }
 return {groups,unreadable};
}

async function readRecord(root,group,name,kind,cache){
 let sig;
 if(cache){
  let info;
  try{info=await lstat(join(root,'relay',name),{bigint:true});}catch{return null;}
  sig=[info.dev,info.ino,info.mtimeNs,info.ctimeNs,info.size,info.mode].join(':');
  if(cache.get(name)?.sig===sig)return cache.get(name).value;
 }
 const source=await readSafe(root,['relay'],name,{maxBytes:RELAY.bytes});
 if(source.kind!=='text')return null;
 let value;
 try{value=JSON.parse(source.text);}catch{return null;}
 if(!validateRelay(value,kind)||value.task!==group.task||value.number!==group.number)return null;
 cache?.set(name,{sig,value});
 return value;
}

// 有効な閉じた記録が一つあれば、以前の破損も解決済み。
async function isClosed(root,group,cache){
 for(const name of group.closed)if(await readRecord(root,group,name,'closed',cache))return true;
 return false;
}

export async function readRelays(root,{cache,verifyClosed=true,task}={}){
 const {groups,unreadable}=await index(root),items=[];
 for(const group of groups.values()){
  if(task!==undefined&&group.task!==task)continue;
  if(group.closed.length){
   if(!verifyClosed||await isClosed(root,group,cache)){
    cache?.delete(group.open);
    continue;
   }
   unreadable.push(...group.closed);
  }
  if(!group.open)continue;
  const item=await readRecord(root,group,group.open,'open',cache);
  if(item)items.push(item);
  else unreadable.push(group.open);
 }
 return {items,unreadable:unreadable.sort()};
}

async function save(root,name,value,kind){
 if(!validateRelay(value,kind)||Buffer.byteLength(JSON.stringify(value))+1>RELAY.bytes)throw Error('中継の記録が不正です');
 const dir=join(root,'relay');
 if(!(await lstat(dir)).isDirectory())throw Error('中継の置き場が不正です');
 return (await createOnce(dir,name,value)).created;
}

export async function createRelay(root,record){
 if(!(await lstat(root)).isDirectory())throw Error('保存先が不正です');
 try{await mkdir(join(root,'relay'),{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
 const {groups}=await index(root);
 let number=1;
 for(const group of groups.values())if(group.task===record.task)number=Math.max(number,group.number+1);
 for(;number<=999999;number++){
  if(await save(root,record.task+'.'+number+'.json',{...record,number},'open'))return {number};
 }
 throw Error('中継の連番が上限を超えました');
}

export async function inspectRelay(root,task,number){
 const {groups}=await index(root),group=groups.get(task+'.'+number);
 if(!group?.open)return {status:'missing'};
 if(await isClosed(root,group))return {status:'already'};
 const item=await readRecord(root,group,group.open,'open');
 return {status:'open',item,closed:group.closed};
}

export async function closeRelay(root,task,number,closed){
 for(;;){
  const current=await inspectRelay(root,task,number);
  if(current.status!=='open')return current.status;
  if(!current.item&&closed.result!=='dropped')throw Error('中継の記録を読めません');
  let slot=current.closed.length?2:1;
  const filename=n=>task+'.'+number+'.closed'+(n===1?'':'-'+n)+'.json';
  while(slot<=9&&current.closed.includes(filename(slot)))slot++;
  if(slot>9)throw Error('中継を閉じ直せる回数を超えました');
  if(await save(root,filename(slot),{...closed,task,number},'closed'))return 'closed';
 }
}
