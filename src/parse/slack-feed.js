import {LIMITS,VALID_SLACK_ID,isTimestamp,validateSlackRecord} from '../contract.js';
const defaults={group:null,from:null,thread:null,postedUntil:null,count:1,needs:null,needsReason:null,assessment:null,summary:null,related:null,replied:false,reacted:false};
const fields=['to','group','from','channel','thread','external','postedAt','postedUntil','count','needs','needsReason','assessment','summary','related','url','replied','reacted'];
const required=['to','channel','external','postedAt','url'];
export function parseSlackFeed(files){
  const records=new Map(),accepted=new Map(),errors=[];let sequence=0;
  for(const {name,text} of files){
    const lines=text.split('\n');lines.pop();
    for(let i=0;i<lines.length;i++){
      sequence++;const line=lines[i];if(!line.trim())continue;let id;
      const fail=message=>errors.push({file:name,line:i+1,...(id?{id}:{}),message,sequence});
      if(Buffer.byteLength(line,'utf8')>LIMITS.slackLineBytes){fail('行が UTF-8 の上限を超えています');continue;}
      let input;try{input=JSON.parse(line);}catch{fail('JSON が不正です');continue;}
      if(!input||typeof input!=='object'||Array.isArray(input)){fail('オブジェクトが必要です');continue;}
      if(typeof input.id==='string'&&VALID_SLACK_ID.test(input.id))id=input.id;
      if(input.v!==1){fail('v は 1 が必要です');continue;}
      if(!id){fail('id が不正です');continue;}
      if(!isTimestamp(input.at)){fail('at は実在する UTC の日時が必要です');continue;}
      const previous=records.get(id);if(!previous&&!required.some(key=>Object.hasOwn(input,key)))continue;
      const patch=Object.fromEntries(fields.filter(key=>Object.hasOwn(input,key)).map(key=>[key,input[key]]));
      const candidate={...(previous??defaults),...patch,id,updatedAt:input.at},problems=validateSlackRecord(candidate);
      if(problems.length){fail(problems.join(' / '));continue;}
      records.set(id,candidate);accepted.set(id,sequence);
    }
  }
  return {value:[...records.values()],errors:errors.filter(e=>!e.id||!(accepted.get(e.id)>e.sequence)).map(({sequence,...error})=>error)};
}
