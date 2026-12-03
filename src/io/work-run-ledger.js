import {mkdir,lstat,readdir,open,rename,unlink} from 'node:fs/promises';import {constants} from 'node:fs';import {join,resolve,isAbsolute} from 'node:path';import {randomUUID} from 'node:crypto';import {setTimeout as delay} from 'node:timers/promises';import {createOnce} from '../answer/store.js';import {parseWorkKey,workKey,commandSha256,RUNNER_SCRIPT,workRunState} from '../answer/work-run.js';import {LIMITS,isTimestamp,VALID_PANE,validateWorkRunRecord,validateWorkExit} from '../contract.js';import {runTail} from '../parse/run-tail.js';
export async function checkWorkDirectory(directory,uid=process.getuid()){
 if(typeof directory!=='string'||!isAbsolute(directory))throw Error('実行記録の置き場が不正です');const info=await lstat(directory);
 if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid||(info.mode&0o777)!==0o700)throw Error('実行記録の置き場が不正です');return info;
}
export async function readWorkJson(directory,name,{uid=process.getuid()}={}){
 await checkWorkDirectory(directory,uid);const file=await open(join(directory,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const info=await file.stat();if(!info.isFile()||info.uid!==uid||(info.mode&0o077)!==0||info.size>65536)throw Error('実行記録が不正です');return JSON.parse(await file.readFile('utf8'));}finally{await file.close();}
}
// Command-free history survives cleanup so an old published ask never becomes a new run.
export async function readWorkRetired(directory,key,{uid=process.getuid()}={}){
 const identity=parseWorkKey(key);if(!identity)throw Error('実行の識別子が不正です');
 try{const value=await readWorkJson(directory,key+'.retired.json',{uid});if(workKey(value)!==key||value.exit&&!validateWorkExit(value.exit)||value.state==='succeeded'&&value.exit?.code!==0||value.state==='failed'&&(!value.exit||value.exit.code===0)||value.state==='ready'&&!value.notStarted||!['ready','succeeded','failed','unknown'].includes(value.state)||typeof value.commandSha256!=='string'||!/^[a-f0-9]{64}$/.test(value.commandSha256)||!isTimestamp(value.at))throw Error();
  return {...identity,key,retired:true,retiredState:value.state,commandSha256:value.commandSha256,at:value.at,...(value.exit?{exit:value.exit}:{}),...(value.notStarted?{notStarted:true}:{})};
 }catch(error){if(error.code==='ENOENT')return null;return {...identity,key,corrupt:true};}
}
export async function createWorkRunLedger({directory,uid=process.getuid(),now=Date.now,log=()=>{}}){
 directory=resolve(directory);const cache=new Map();
 try{await mkdir(directory,{recursive:true,mode:0o700});await checkWorkDirectory(directory,uid);
  for(const name of await readdir(directory)){const key=name.endsWith('.json')?name.slice(0,-5):'';if(!parseWorkKey(key))continue;const info=await lstat(join(directory,name));if(info.isFile()&&!info.isSymbolicLink()&&info.uid===uid&&now()-info.mtimeMs>7*86400000){
   const value=await status(key),state=workRunState(value,now()),identity=parseWorkKey(key);const retired={...identity,commandSha256:value.commandSha256??'0'.repeat(64),at:value.at??new Date(now()).toISOString(),state:['ready','failed','succeeded'].includes(state)?state:'unknown',...(value.exit?{exit:value.exit}:{}),...(value.notStarted?{notStarted:true}:{})};
   await createOnce(directory,key+'.retired.json',retired);
   for(const suffix of ['.json','.start.json','.exit.json'])await unlink(join(directory,key+suffix)).catch(()=>{});
  }}
 }catch{log('実行を無効にしました: 実行記録の置き場を安全に使用できません');return null;}
 async function record(key){const identity=parseWorkKey(key);if(!identity)throw Error('実行の識別子が不正です');const retired=await readWorkRetired(directory,key,{uid});if(retired)return retired;try{const value=await readWorkJson(directory,key+'.json',{uid});if(!validateWorkRunRecord(value)||workKey(value)!==key||commandSha256(value.command)!==value.commandSha256)throw Error();return {...value,key};}catch{return {...identity,key,corrupt:true};}}
 async function change(key,patch){await checkWorkDirectory(directory,uid);const old=await record(key);if(old.corrupt||old.retired)throw Error('実行記録を読めません');const {key:ignored,...value}={...old,...patch},temp=join(directory,`.tmp-${randomUUID()}`);try{const file=await open(temp,'wx',0o600);try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync();}finally{await file.close();}await rename(temp,join(directory,key+'.json'));}finally{await unlink(temp).catch(()=>{});}}
 async function status(key){const value=await record(key);if(value.corrupt||value.retired)return value;for(const kind of ['start','exit']){try{const data=await readWorkJson(directory,`${key}.${kind}.json`,{uid}),valid=kind==='start'?Number.isInteger(data.pid)&&data.pid>0&&isTimestamp(data.at):validateWorkExit(data);if(!valid)throw Error();value[kind]=data;}catch(error){if(error.code!=='ENOENT')value.corrupt=true;}}
  if(value.start){try{process.kill(value.start.pid,0);value.alive=true;}catch(error){value.alive=error.code==='EPERM';}}return value;
 }
 return {directory,runner:{node:process.execPath,script:RUNNER_SCRIPT,directory},
  async claim(input){await checkWorkDirectory(directory,uid);if(!validateWorkRunRecord(input)||commandSha256(input.command)!==input.commandSha256)throw Error('実行記録が不正です');const key=workKey(input);if(await readWorkRetired(directory,key,{uid}))return {created:false,key};const {created}=await createOnce(directory,key+'.json',input);return {created,key};},
  async setPane(key,paneId){if(typeof paneId!=='string'||!VALID_PANE.test(paneId))throw Error('pane が不正です');await change(key,{paneId});},
  notStarted:key=>change(key,{notStarted:true}),
  async waitStarted(key,{timeout=3000}={}){const deadline=performance.now()+timeout;do{const value=await status(key);if(value.start)return true;if(performance.now()>=deadline)return false;await delay(Math.min(50,Math.max(0,deadline-performance.now())));}while(true);},
  async read({herdr,at=now()}={}){await checkWorkDirectory(directory,uid);const keys=[...new Set((await readdir(directory)).map(name=>name.endsWith('.retired.json')?name.slice(0,-13):name.endsWith('.json')?name.slice(0,-5):'').filter(key=>parseWorkKey(key)))].sort(),entries=await Promise.all(keys.map(key=>status(key)));let reads=0;
   const visible=entries.filter(e=>!e.corrupt&&!e.retired&&e.paneId&&!e.notStarted).sort((a,b)=>Number(Boolean(a.exit))-Number(Boolean(b.exit))||Date.parse(b.at)-Date.parse(a.at));
   for(const value of visible){const saved=cache.get(value.key),finished=Boolean(value.exit),fresh=saved&&(finished?saved.finished:!saved.finished&&at-saved.at<2000);if(fresh){Object.assign(value,saved.result);continue;}if(!herdr||reads>=LIMITS.runTailReads)continue;reads++;
    try{const read=await herdr.paneRead(value.paneId,{lines:LIMITS.runTailLines});if(read.ok){const result=runTail(read.stdout);cache.set(value.key,{at,finished,result});Object.assign(value,result);}}catch{/* Tail failure never changes run state. */}
   }
   const present=new Set(entries.map(e=>e.key));for(const key of cache.keys())if(!present.has(key))cache.delete(key);return {entries,runner:this.runner};
  },
 };
}
