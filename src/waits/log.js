import {VALID_ID,WAITS,WAIT_KINDS} from '../contract.js';
import {validParts} from '../parse/date.js';
import {prParts} from '../parse/pr.js';
import {slackRecordId} from '../parse/slack-ref.js';

function requireField(ok,name){
  if(!ok)throw Error(name+' が不正です');
}
const line=s=>typeof s==='string' && s.trim() && !/[\r\n\u2028\u2029]/.test(s);
const taskId=s=>typeof s==='string' && VALID_ID.test(s);
const waitId=s=>typeof s==='string' && /^w-[a-f0-9]{8}$/i.test(s);

export function iso(s){
  const m=typeof s==='string' && /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d{1,6})?)?(Z|[+-]\d\d:?\d\d)?$/.exec(s);
  requireField(m && validParts(...m.slice(1,6).map(Number),+(m[6]??0)) && Number.isFinite(Date.parse(s)),'時刻');
  const extra=m[0].match(/\.[0-9]{3}([0-9]{1,3})/)?.[1]??'';
  return new Date(s).toISOString().slice(0,-1)+extra+'Z';
}
function utc(s){
  iso(s);
  requireField(/T\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(s),'UTC');
}
export function thread(url){
  const record=slackRecordId(url);
  requireField(record,'Slack URL');
  const [channel,ts]=record.split(':');
  const parent=new URL(url).searchParams.get('thread_ts')??ts;
  requireField(/^\d{10}\.\d{6}$/.test(parent),'thread_ts');
  return {key:channel+':'+parent,ts};
}
export const slackTime=ts=>new Date(Number(ts.slice(0,10))*1000).toISOString().slice(0,19)+ts.slice(10)+'Z';

export function slackTimestamp(since){
  const fraction=(since.split('.')[1]?.slice(0,-1)??'').padEnd(6,'0');
  return Math.floor(Date.parse(since)/1000)+'.'+fraction;
}

export const targetFields=Object.freeze({pr:'url expect since','slack-reply':'url since from',datetime:'due',manual:''});
const common='v op at id kind what then impact task ref label origin src look';
function validateAdd(e){
  requireField(waitId(e.id) && WAIT_KINDS.includes(e.kind),'id/kind');
  const allowed=(common+' '+targetFields[e.kind]).split(' ');
  requireField(Object.keys(e).every(key=>allowed.includes(key)),'add');
  for(const k of ['what','then'])requireField(line(e[k]) && [...e[k]].length<=200,k);
  for(const k of ['label','ref','src'])requireField(e[k]==null || line(e[k]),k);
  requireField(e.task==null || taskId(e.task),'task');
  requireField(['high','mid','low'].includes(e.impact),'impact');
  requireField(['cli','import','auto'].includes(e.origin),'origin');
  utc(e.look);
  if(e.kind==='pr'){
    requireField(prParts(e.url) && ['review','merged','released'].includes(e.expect),'PR');
    if(e.since!==null)utc(e.since);
  }
  if(e.kind==='datetime')utc(e.due);
  if(e.kind==='slack-reply'){
    thread(e.url);
    utc(e.since);
    requireField(Array.isArray(e.from) && e.from.every(u=>typeof u==='string' && /^[UW][A-Z0-9]+$/.test(u)),'from');
  }
}

/** @returns {import('../contract.js').WaitAdd} */
export function makeAdd(fields,id,at,limits=WAITS){
  const e={impact:'mid',origin:'cli',task:null,ref:null,label:null,src:null,...fields,v:1,op:'add',id,at};
  utc(at);
  if(e.kind==='slack-reply'){
    e.since??=slackTime(thread(e.url).ts);
    e.from??=[];
  }
  if(e.kind==='pr')e.since??=null;
  e.look??=e.kind==='datetime'?e.due:new Date(Date.parse(e.since??at)+limits.staleMs).toISOString();
  validateAdd(e);
  return e;
}

/** @param {import('../contract.js').WaitEvent} e */
export function applyEvent(state,e,limits=WAITS){
  const {op,id,task,at}=e;
  requireField(e.v===1,'v');
  utc(at);
  if(op==='add'){
    validateAdd(e);
    requireField(!state.waits.has(id) && (!e.src || !state.sources.has(e.src)),'id/src 重複');
    state.waits.set(id,{...e});
    if(e.src)state.sources.add(e.src);
    return;
  }
  requireField(e.note==null || line(e.note),'note');
  if(op==='none' || op==='seal'){
    requireField(taskId(task),'task');
    if(op==='none'){
      requireField(line(e.note),'note');
      state.none.set(task,Date.parse(at));
    }else{
      requireField(Array.isArray(e.carried) && e.carried.every(waitId),'carried');
      state.seals.set(task,Date.parse(at));
    }
    return;
  }
  const w=state.waits.get(id);
  const match=typeof id==='string' && /^([^#]+)#(\d+)$/.exec(id);
  const pr=match && prParts('https://github.com/'+match[1]+'/pull/'+match[2]);
  requireField(w?!w.closed:pr,'対象');
  if(op==='close'){
    requireField(w && ['met','dropped'].includes(e.reason),'close');
    w.closed=at;
  }else if(op==='assign'){
    requireField(taskId(task),'task');
    if(w)w.task=task;
    else state.assigned.set(id,task);
  }else if(op==='snooze'){
    utc(e.until);
    const span=Date.parse(e.until)-Date.parse(at);
    requireField(span>0,'until');
    if(limits)requireField(span<=limits.snoozeMaxMs,'until');
    if(w)Object.assign(w,{look:e.until,snoozed:at});
    else state.snoozes.set(id,Date.parse(e.until));
  }else throw Error('op が不正です');
}

export function foldLog(text){
  const state={none:new Map(),seals:new Map(),waits:new Map(),sources:new Set(),assigned:new Map(),snoozes:new Map(),errors:[]};
  if(text)text.replace(/\n$/,'').split('\n').forEach((row,i)=>{
    // 追記時の上限を変更しても、過去の先送りは有効。
    try{applyEvent(state,JSON.parse(row),null);}
    catch{state.errors.push(i+1);}
  });
  return state;
}
