import {isTimestamp} from '../contract.js';
import {slackRecordId} from './slack-ref.js';

const fields=new Map([['since',[]],['ask',['id','ask','openId','url']],['no-reply',['id','reason']],['replied',['id','ref']]]);
export const validReason=value=>typeof value==='string'&&value.trim()!==''&&[...value].length<=200&&!/[\p{Cc}\u2028\u2029]/u.test(value);
export const laterReply=(id,replyId)=>replyId!==null&&replyId.split(':')[1]>id.split(':')[1];
function valid(row){
 const keys=fields.get(row?.kind);
 if(!keys||row.v!==1||!isTimestamp(row.at)||Object.keys(row).length!==3+keys.length||!keys.every(k=>Object.hasOwn(row,k)))return false;
 if(row.kind==='since')return true;
 if(typeof row.id!=='string'||!/^[A-Z0-9]+:\d{10}\.\d{6}$/.test(row.id))return false;
 if(row.kind==='no-reply')return validReason(row.reason);
 if(row.kind==='replied')return laterReply(row.id,slackRecordId(row.ref));
 return Number.isSafeInteger(row.ask)&&row.ask>0&&typeof row.openId==='string'&&row.openId.trim()!==''&&slackRecordId(row.url)===row.id&&[...row.url].length<=500;
}

/** @returns {import('../contract.js').CheckExtra<import('../contract.js').SlackTriage>} */
export function parseSlackTriage(text){
 let since=null;
 const marks=new Map();
 for(const [i,line] of text.split('\n').entries()){
  if(!line.trim())continue;
  let row;
  try{row=JSON.parse(line);}catch{row=null;}
  if(!valid(row)||row.kind==='since'&&since!==null)return {ok:false,reason:'triage.jsonl の '+(i+1)+' 行目が不正です'};
  const {kind,at,id,ask,openId,url}=row;
  if(kind==='since')since=at;
  else marks.set(id,kind==='ask'?{kind,at,ask,openId,url}:kind==='no-reply'?{kind,at,reason:row.reason}:{kind,at});
 }
 return {ok:true,since,marks};
}
