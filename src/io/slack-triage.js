import {constants} from 'node:fs';
import {mkdir,open} from 'node:fs/promises';
import {join} from 'node:path';
import {LIMITS,SLACK_TRIAGE} from '../contract.js';
import {parseSlackTriage} from '../parse/slack-triage.js';
import {readSafe} from './read-sources.js';

const [dir,name]=SLACK_TRIAGE;
const source=root=>readSafe(root,[dir],name,{maxBytes:LIMITS.slackTriageBytes});
export async function readSlackTriage(cosRoot){
 const file=await source(cosRoot);
 return file.kind==='error'?{ok:false,reason:file.reason}:parseSlackTriage(file.text??'');
}

export async function appendSlackTriage(cosRoot,lines){
 const file=await source(cosRoot);
 if(file.kind==='error')throw Error(file.reason);
 const old=file.text??'',data=(old&&!old.endsWith('\n')?'\n':'')+lines.map(row=>JSON.stringify(row)).join('\n')+'\n';
 if(Buffer.byteLength(old)+Buffer.byteLength(data)>LIMITS.slackTriageBytes)throw Error('triage.jsonl の上限を超えます');
 const parsed=parseSlackTriage(old+data);
 if(!parsed.ok)throw Error(parsed.reason);
 await mkdir(join(cosRoot,dir),{recursive:true,mode:0o700});
 const {O_WRONLY,O_APPEND,O_CREAT,O_NOFOLLOW}=constants;
 const handle=await open(join(cosRoot,dir,name),O_WRONLY|O_APPEND|O_CREAT|O_NOFOLLOW,0o600);
 try{
  const {bytesWritten}=await handle.write(data);
  if(bytesWritten!==Buffer.byteLength(data))throw Error('追記が途中で止まった');
 }finally{await handle.close();}
}
