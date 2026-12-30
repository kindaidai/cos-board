import {COS_TASK_ID} from '../contract.js';
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createRecordCache} from '../answer/store.js';
import {createSlackFeedCache,readSafe} from '../io/read-sources.js';
import {items} from './items.js';
import {readSnapshot} from './read-snapshot.js';
import {createEventStore} from './store.js';

/** @returns {Promise<{code:number,stdout:string,stderr:string}>} */
export async function runEvents(options,{read=readSnapshot,now=Date.now,sleep=ms=>delay(ms,undefined,{signal:options.signal}),pid=process.pid,onWarning}={}) {
 const {cosRoot,intervalMs=1000,settleMs=1000,urgentSettleMs=3000,maxFailures=300,maxLedgerFailures=30,startupRetries=5,batchCooldownMs=30000,answerRepeatMs=120000}=options;
 const poll=urgentSettleMs<settleMs;
 const readOptions={...options,slackFeedCache:createSlackFeedCache(),recordCache:createRecordCache(),relayCache:new Map()};
 let warnings=[],failures=0,ledgerFailures=0;
 const nextSnapshot=async()=>{const value=await read(readOptions);if(value.ledger.ok){ledgerFailures=0;failures=value.herdr?0:failures+1;}else ledgerFailures++;return value;};
 const result=(code,stdout='',error='')=>({code,stdout,stderr:[...warnings,error].filter(Boolean).join('\n')});
 const owner=async()=>{const p=await readSafe(cosRoot,[],'watch.pid');return p.kind==='text'&&p.text.trim()===String(pid);};
 const handed=()=>result(3,'別の見張りに引き継ぎました\n');
 try {
  const ledger=await readSafe(cosRoot,[],'ledger.md');
  if(ledger.kind!=='text')return result(2,'','台帳がありません、または読めません');
  const file=await open(join(cosRoot,'watch.pid'),constants.O_WRONLY|constants.O_CREAT|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600);
  try {
   if(!(await file.stat()).isFile())throw new Error('watch.pid は通常のファイルが必要です');
   await file.truncate(0);await file.writeFile(String(pid)+'\n');
  }finally{await file.close();}
  let snapshot=await nextSnapshot();
  if(!snapshot.ledger.ok)return result(2,'','台帳を解釈できません');
  for(let retry=0;!snapshot.herdr&&snapshot.ledger.ok&&retry<startupRetries;retry++){
   if(options.signal?.aborted)return result(0);
   if(!await owner())return handed();
   await sleep(intervalMs);
   if(!await owner())return handed();
   snapshot=await nextSnapshot();
  }
  const startupFailed=snapshot.ledger.ok&&!snapshot.herdr;
  const store=await createEventStore(options.stateDir,{cosRoot});
  for(const id of options.done??[]){const done=await store.markDone(id,now());if(!done.ok){if(onWarning)onWarning(done.reason);else warnings.push(done.reason);}}
  const pending=async current=>{
   const seen=await store.readSeenDetails();return items(current,now(),seen).filter(item=>{const previous=seen.get(item.key);return !previous||(item.kind==='answer'&&now()-previous.at>=Math.min(1800000,answerRepeatMs*2**Math.min(20,previous.count-1)));});
  };
  let coolingKeys=null,deadline=null;
  for(;;) {
   if(options.signal?.aborted)return result(0);
   if(!await owner())return handed();
   if(!snapshot.ledger.ok){
    if(ledgerFailures>=maxLedgerFailures)return result(2,'',snapshot.ledger.reason??'台帳の取得が続けて失敗しました');
    const remaining=deadline===null?0:deadline-now();
    await sleep(remaining>0?Math.min(intervalMs,remaining):intervalMs);
    snapshot=await nextSnapshot();continue;
   }
   if(deadline===null&&snapshot.herdr&&!snapshot.ledger.errors?.length)await store.pruneDone(new Set([...snapshot.rows.map(r=>r.id),...(snapshot.cos?[COS_TASK_ID]:[]),'-']));
   let current=await pending(snapshot);
   if(current.length&&!startupFailed) {
    if(!poll){
     await sleep(settleMs);
     if(!await owner())return handed();
     snapshot=await nextSnapshot();
     if(!snapshot.ledger.ok)continue;
     current=await pending(snapshot);
    }else if(!coolingKeys||coolingKeys!==JSON.stringify(current.map(item=>item.key))){
     // 台帳が一時的に読めなくても、最初の締め切りを保つ。
     const time=now();
     deadline??=time+settleMs;
     if(current.some(item=>item.urgent))deadline=Math.min(deadline,time+urgentSettleMs);
     if(time<deadline&&failures<maxFailures){
      await sleep(Math.min(intervalMs,deadline-time));
      if(!await owner())return handed();
      snapshot=await nextSnapshot();continue;
     }
    }
   }
   deadline=null;coolingKeys=null;
   if(current.length) {
    const keys=current.map(item=>item.key),latest=await store.latest();
    const remaining=latest&&JSON.stringify(latest.keys)===JSON.stringify(keys)?batchCooldownMs-(now()-Date.parse(latest.emittedAt)):0;
    if(remaining>0&&!startupFailed&&failures<maxFailures){
     if(poll)coolingKeys=JSON.stringify(keys);
     await sleep(poll?Math.min(intervalMs,remaining):remaining);
     if(!await owner())return handed();
     snapshot=await nextSnapshot();continue;
    }
    if(!await owner())return handed();
    const batch=await store.saveBatch(keys,now());await store.pruneBatches();
    const failed=startupFailed||failures>=maxFailures;
    return result(failed?1:0,current.map(item=>item.line).join('\n')+`\nbatch\t${batch.id}\n`,failed?snapshot.herdrError||'Herdr の一覧取得が続けて失敗しました':'');
   }
   if(!snapshot.herdr&&(startupFailed||failures>=maxFailures))return result(1,'',snapshot.herdrError||'Herdr の一覧取得が続けて失敗しました');
   await sleep(intervalMs);snapshot=await nextSnapshot();
  }
 } catch(error) {
  if(error.name==='AbortError')return result(0);
  return result(2,'','見張りを続けられません: '+String(error.message).replace(/[\r\n]/g,' '));
 }
}
