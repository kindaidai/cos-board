import {identifyActor} from '../answer/operations.js';
import {DELIVERY,LIMITS,VALID_ID,VALID_ASK_NUMBER,RELAY} from '../contract.js';
import {listSafe,readSafe} from '../io/read-sources.js';
import {closeRelay,inspectRelay,readRelays} from '../io/relay.js';
import {parseTaskState} from '../parse/task-state.js';
import {requestSections} from '../parse/brief.js';

const result=(code,stderr='',stdout='')=>({code,stderr,stdout});
const usage=result(2,'使い方: cos-relay [--cos-root PATH] list [<ID>] | done <ID> <連番> [<宛先>:<依頼番号>…] [--note "<したこと>"] | drop <ID> <連番> "<理由>"');
const validNote=text=>text?.trim()&&[...text].length<=RELAY.noteChars;

async function list(root,id){
 const {items,unreadable}=await readRelays(root);
 const lines=[];
 for(const item of items){
  if(id&&item.task!==id)continue;
  const targets=item.kind==='relay'?item.to:item.hints;
  lines.push([item.task+'/relay/'+item.number,item.kind,targets.join(',')||'-',item.at,item.text].join('\t')+'\n');
 }
 return result(unreadable.length?5:0,unreadable.join('\n'),lines.join(''));
}

async function verifyDelivery(root,{to,request},ref){
 const dirs=['tasks',to],label=`宛先 ${to} の依頼 ${request}`;
 if((await listSafe(root,dirs)).kind!=='list')return `宛先 ${to} のタスクがありません。渡さないなら cos-relay drop に理由を書いて閉じてください`;
 const state=await readSafe(root,dirs,'state.md');
 const row=parseTaskState(state.text??'').value.requests.find(r=>r.number===request);
 if(!row)return label+' がありません';
 if(![DELIVERY.SENT,DELIVERY.RECEIVED].includes(row.delivery))return label+` は ${row.delivery} です。送信済みになってから閉じてください`;
 const brief=await readSafe(root,dirs,'brief.md',{maxBytes:LIMITS.briefBytes});
 const sections=requestSections(brief.text??'').filter(s=>s.number===request);
 if(!sections.length)return label+' がありません';
 if(sections.length>1)return label+' の見出しが複数あります';
 const word=new RegExp('(?<![A-Za-z0-9._/-])'+ref.replaceAll('.','\\.')+'(?![A-Za-z0-9_/-])');
 if(!word.test(sections[0].body))return `宛先 ${to} の brief.md の依頼 ${request} に ${ref} の記載がありません。どの中継かを依頼に書いてから閉じてください`;
}

function parseClose(command,args){
 if(command==='drop'){
  if(args.length!==1||!validNote(args[0]))return null;
  return {result:'dropped',note:args[0],delivered:[]};
 }
 if(command!=='done'||!args.length)return null;
 const delivered=[];
 let note='';
 for(let i=0;i<args.length;i++){
  if(args[i]==='--note'){
   if(note||!validNote(args[++i]))return null;
   note=args[i];
  }else{
   const pair=args[i].split(':'),[to,n]=pair;
   if(pair.length!==2||!VALID_ID.test(to)||to==='cos'||!VALID_ASK_NUMBER.test(n))return null;
   delivered.push({to,request:Number(n)});
  }
 }
 return {result:'done',delivered,note};
}

const conflict=status=>status==='already'?result(3,'もう閉じています'):result(2,'中継がありません');
export async function runRelay(root,[command,id,n,...args],session){
 if(command==='list')return n===undefined&&(id===undefined||VALID_ID.test(id))?list(root,id):usage;
 if(!VALID_ID.test(id??'')||!/^[1-9]\d{0,5}$/.test(n))return usage;
 const close=parseClose(command,args);
 if(!close)return usage;
 const actor=await identifyActor(root,id,session);
 if(actor.role!=='cos')return result(4,'閉じられるのは CoS だけです');
 const number=Number(n);
 if(command==='done'){
  const {status,item}=await inspectRelay(root,id,number);
  if(status!=='open')return conflict(status);
  if(!item)return result(5,'中継の記録を読めません');
  for(const to of item.to){
   if(to==='cos'){
    if(!close.note)return result(2,'cos 宛の中継には --note が必要です');
   }else if(!close.delivered.some(d=>d.to===to))return result(2,`この中継の宛先 ${to} が入っていません。渡した先を全部 <宛先>:<依頼番号> で並べてください`);
  }
  for(const pair of close.delivered){
   const error=await verifyDelivery(root,pair,id+'/relay/'+n);
   if(error)return result(2,error);
  }
 }
 const status=await closeRelay(root,id,number,{version:1,...close,at:new Date().toISOString(),session});
 return status==='closed'?result(0):conflict(status);
}
