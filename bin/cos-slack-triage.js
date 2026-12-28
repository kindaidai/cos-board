#!/usr/bin/env node
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {COS_TASK_ID,LIMITS,isTimestamp} from '../src/contract.js';
import {hashAsk} from '../src/answer/operations.js';
import {readAskRecords} from '../src/answer/store.js';
import {readSafe} from '../src/io/read-sources.js';
import {appendSlackTriage,readSlackTriage} from '../src/io/slack-triage.js';
import {slackRecordId,slackRefIds} from '../src/parse/slack-ref.js';
import {validReason} from '../src/parse/slack-triage.js';
import {slackChoices} from '../src/judge/slack-open.js';

async function published(root,value,targets){
 const ask=Number(value);
 if(!/^[1-9]\d*$/.test(value)||!Number.isSafeInteger(ask))throw Error('札の連番が不正です');
 const records=await readAskRecords(root,COS_TASK_ID),record=records.find(r=>r.number===ask);
 if(!record?.open||record.error||record.ambiguous)throw Error('公開済みの札を読めません');
 if(record.answer?.withdrawn)throw Error('取り下げ済みの札です');
 const {openId,askSha256,options}=record.open;
 const file=await readSafe(root,['tasks',COS_TASK_ID,'ask'],ask+'.md',{maxBytes:LIMITS.askBytes});
 if(file.kind!=='text'||hashAsk(file.text)!==askSha256)throw Error('札の本文が無いか公開時と違います');
 const ids=new Set(slackRefIds(file.text));
 if(targets.some(t=>!ids.has(t.id)))throw Error('札の本文に対象の URL がありません');
 if(!slackChoices.every(pattern=>options.some(o=>pattern.test(o.text))))throw Error('札の選択肢が揃っていません');
 return {ask,openId};
}

async function main(args){
 let root=resolve(homedir(),'develop','.cos');
 if(args[0]==='--cos-root'){
  if(!args[1]||args[1].startsWith('--'))throw Error('置き場を指定してください');
  root=resolve(args[1].replace(/^~(?=\/|$)/,homedir()));
  args=args.slice(2);
 }
 const [kind,value,...urls]=args,now=new Date(),base={v:1,at:now.toISOString(),kind};
 let lines;
 if(kind==='since'){
  const at=value??base.at;
  if(urls.length||!isTimestamp(at)||Date.parse(at)>+now)throw Error('現在以前の UTC の日時を指定してください');
  const current=await readSlackTriage(root);
  if(!current.ok)throw Error(current.reason);
  if(current.since!==null)throw Error('起点は設定済みです '+current.since);
  lines=[{...base,at}];
 }else{
  if(!urls.length)throw Error('命令と対象の URL を指定してください');
  const targets=urls.map(url=>{
   const id=slackRecordId(url);
   if(!id||kind==='ask'&&[...url].length>500)throw Error('対象の permalink が不正です');
   return {id,url};
  });
  if(kind==='ask'){
   const link=await published(root,value,targets);
   lines=targets.map(target=>({...base,...target,...link}));
  }else if(kind==='no-reply'){
   if(!validReason(value))throw Error('理由は制御文字を含まない 1〜200 字で指定してください');
   lines=targets.map(({id})=>({...base,id,reason:value}));
  }else if(kind==='replied'){
   const reply=slackRecordId(value);
   if(!reply)throw Error('返信の permalink が不正です');
   const host=new URL(value).hostname,ts=reply.split(':')[1];
   if(targets.some(({id,url})=>new URL(url).hostname!==host||id.split(':')[1]>=ts))throw Error('同じ workspace で対象より後の返信を指定してください');
   lines=targets.map(({id})=>({...base,id,ref:value}));
  }else throw Error('命令が不正です');
 }
 await appendSlackTriage(root,lines);
 for(const line of lines)console.log(kind+'\t'+(line.id??''));
}
main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=2;});
