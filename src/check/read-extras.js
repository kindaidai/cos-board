import {readRelays} from '../io/relay.js';
import {lstat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {dirname,basename,join} from 'node:path';
import {readInbox} from '../io/inbox.js';
import {readSafe,listSafe} from '../io/read-sources.js';
import {createEventStore,eventDirectory} from '../watch/store.js';
import {readSlackHistory} from '../io/slack-history.js';
import {readSlackTriage} from '../io/slack-triage.js';
import {parseTaskState} from '../parse/task-state.js';
import {slackRoutes} from '../judge/slack-open.js';
import {CHECK,LIMITS,PHASE,SLACK_HEARTBEAT,isTimestamp} from '../contract.js';
const exec=promisify(execFile);
const defaultCommandOf=async pid=>{try{return (await exec('ps',['-o','command=','-p',String(pid)],{timeout:2000,maxBuffer:65536})).stdout;}catch(error){if(error.code===1)return '';throw error;}};
const failure=error=>({ok:false,reason:String(error.message??error).replace(/[\r\n]/g,' ')});
const attempt=async fn=>{try{return {ok:true,...await fn()};}catch(error){return failure(error);}};
const sourceError=source=>{if(source.kind==='error')throw Error(source.reason);return source;};

/** @returns {Promise<import('../contract.js').CheckExtras>} */
export async function readCheckExtras(options){return createCheckExtrasReader({...options,cacheMs:0})();}

/** ボードでは追加IOを10秒、pidのコマンド名を30秒再利用する。置き場が無ければ作らない。 */
export function createCheckExtrasReader({cosRoot,stateDir,slackHeartbeat,slackFeed,commandOf=defaultCommandOf,now=Date.now,cacheMs=CHECK.extrasCacheMs}) {
 let cached=null,cachedAt=-Infinity,inFlight=null,store=null;
 const commands=new Map(),emissions=new Map(),relayCache=new Map();
 async function alive(pid){
  try{process.kill(pid,0);}catch(error){if(error.code==='ESRCH')return false;if(error.code!=='EPERM')throw error;}
  let entry=commands.get(pid);
  if(!entry||now()-entry.at>=30000){entry={at:now(),command:await commandOf(pid)};commands.set(pid,entry);}
  return /(?:^|[\s/])cos-(?:events|watch)(?:\.js)?(?:\s|$)/.test(entry.command);
 }
 async function load(){
  const slackTriage=await readSlackTriage(cosRoot);
  const [watch,events,slackWatch,lastCheck,archive,inbox,relays,slackHistory]=await Promise.all([
   attempt(async()=>{
    const source=sourceError(await readSafe(cosRoot,[],'watch.pid'));
    if(source.kind==='missing')return {pid:null,alive:false,startedAt:null};
    if(!/^[1-9]\d*$/.test(source.text.trim())||!Number.isSafeInteger(Number(source.text.trim())))throw Error('watch.pid が不正です');
    const pid=Number(source.text.trim());return {pid,alive:await alive(pid),startedAt:source.mtime};
   }),
   attempt(async()=>{
    const root=await eventDirectory(stateDir,cosRoot),list=sourceError(await listSafe(root,[]));
    if(list.kind==='missing')return {used:false,batches:[],seen:new Map()};
    store??=await createEventStore(stateDir,{cosRoot});
    const [batches,seen]=await Promise.all([store.listBatches(),store.readSeen()]);
    const doneNames=list.names.filter(name=>/^done-[a-f0-9]{8}$/.test(name));
    for(const name of emissions.keys())if(!doneNames.includes(name))emissions.delete(name);
    const times=await Promise.all(doneNames.map(async name=>{
     const info=await lstat(join(root,name),{bigint:true}),sig=`${info.ino}:${info.mtimeNs}:${info.size}:${info.mode}`;
     if(emissions.get(name)?.sig===sig)return emissions.get(name).at;
     const source=sourceError(await readSafe(root,[],name));if(source.kind==='missing')return null;
     const value=JSON.parse(source.text);if(value?.version!==1||!isTimestamp(value.emittedAt))throw Error('確認済みの印の時刻が不正です');
     emissions.set(name,{sig,at:value.emittedAt});return value.emittedAt;
    }));
    const latest=Math.max(0,...batches.map(batch=>Date.parse(batch.emittedAt)),...times.map(at=>Date.parse(at)||0));
    return {used:list.names.some(name=>/^batch-[a-f0-9]{8}\.json$|^done-[a-f0-9]{8}$/.test(name)),batches,seen,latestEmittedAt:latest?new Date(latest).toISOString():null};
   }),
   attempt(async()=>{
    const feed=sourceError(await listSafe(cosRoot,['slack','feed']));if(feed.kind==='missing')return {enabled:false,at:null};
    const source=sourceError(await (slackHeartbeat?readSafe(dirname(slackHeartbeat),[],basename(slackHeartbeat)):readSafe(cosRoot,SLACK_HEARTBEAT.slice(0,-1),SLACK_HEARTBEAT.at(-1))));
    return {enabled:true,at:source.kind==='missing'?null:source.mtime};
   }),
   attempt(async()=>{
    const root=await eventDirectory(stateDir,cosRoot),source=sourceError(await readSafe(root,[],'check-last.json'));
    if(source.kind==='missing')return {at:null};
    let value;try{value=JSON.parse(source.text);}catch{throw Error('check-last.json が壊れています');}
    if(value?.version!==1||!isTimestamp(value.at)||!Number.isSafeInteger(value.lines)||value.lines<0)throw Error('check-last.json の形が不正です');
    return {at:value.at};
   }),
   attempt(async()=>{
    const list=sourceError(await listSafe(cosRoot,['archive','tasks']));
    const ids=list.kind==='missing'?[]:list.names,movedAt=Object.create(null);
    await Promise.all(ids.map(async id=>{
     const info=await lstat(join(cosRoot,'archive','tasks',id)).catch(()=>null);
     if(info?.isDirectory())movedAt[id]=info.ctime.toISOString();
    }));
    if(!slackTriage.ok||slackTriage.since===null)return {ids,movedAt};
    const cutoff=Math.max(Date.parse(slackTriage.since),now()-CHECK.slackOpenMaxAgeMs);
    const slackIds=new Set(),slackUnreadable=[],routes=[];
    for(const id of ids){
     if(!movedAt[id]||Date.parse(movedAt[id])<cutoff)continue;
     const path=['archive','tasks',id];
     const files=await Promise.all([readSafe(cosRoot,path,'brief.md',{maxBytes:LIMITS.briefBytes}),readSafe(cosRoot,path,'state.md'),readSafe(cosRoot,path,'report.log')]);
     if(files.some(file=>file.kind==='error'))slackUnreadable.push(id);
     const [briefText,stateText,reportText]=files.map(file=>file.text??'');
     const cancel=parseTaskState(stateText).value?.phase===PHASE.CANCEL;
     for(const {slackId,request,at} of slackRoutes({id,cancel,briefText,stateText,reportText})){
      slackIds.add(slackId);routes.push({id:slackId,task:id,request,at});
     }
    }
    return {ids,movedAt,slackIds:[...slackIds],slackRoutes:routes,slackUnreadable};
   }),
   attempt(()=>readInbox(cosRoot)),
   attempt(()=>readRelays(cosRoot,{cache:relayCache,verifyClosed:true})),
   attempt(async()=>({records:await readSlackHistory(cosRoot,slackTriage,slackFeed)})),
  ]);
  return {watch,events,slackWatch,slackTriage,slackHistory,lastCheck,archive,inbox,relays};
 }
 return async()=>{
  if(cached&&now()-cachedAt<cacheMs)return cached;
  if(inFlight)return inFlight;
  inFlight=load().then(value=>{cached=value;cachedAt=now();return value;}).finally(()=>{inFlight=null;});return inFlight;
 };
}
