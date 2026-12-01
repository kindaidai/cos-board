import {mkdir,lstat,open,rename,unlink} from 'node:fs/promises';import {constants} from 'node:fs';import {join} from 'node:path';import {randomUUID} from 'node:crypto';
import {VALID_SLACK_ID,isTimestamp,LIMITS} from '../contract.js';
export async function createSlackSeen({directory,uid=process.getuid(),log=()=>{}}={}){
  let entries=new Map(),pending=Promise.resolve();const warn=()=>{try{log('Slack の「見た」の記録を読めません。空の記録で始めます');}catch{}};
  const safe=async()=>{const info=await lstat(directory);if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid)throw Error('状態ディレクトリを安全に使用できません');return info;};
  const trim=map=>new Map([...map].sort((a,b)=>Date.parse(a[1])-Date.parse(b[1])||(a[0]<b[0]?-1:a[0]>b[0]?1:0)).slice(-LIMITS.slackSeen));
  try{
    // 存在しない置き場は、保存するまでは作らない。
    try{await safe();}catch(error){if(error.code!=='ENOENT')return null;}
    const path=join(directory,'slack-seen.json');let file;
    try{
      const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.uid!==uid)return null;
      file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const opened=await file.stat();
      if(!opened.isFile()||opened.uid!==uid||opened.dev!==info.dev||opened.ino!==info.ino)return null;
      if(opened.size>1048576){warn();}else{
        const buffer=Buffer.alloc(1048577);const {bytesRead}=await file.read(buffer,0,buffer.length,0);
        if(bytesRead>1048576)throw Error('大きすぎる記録');const data=JSON.parse(buffer.subarray(0,bytesRead).toString('utf8'));
        if(data?.version!==1||!data.seen||typeof data.seen!=='object'||Array.isArray(data.seen)||Object.entries(data.seen).some(([id,at])=>!VALID_SLACK_ID.test(id)||!isTimestamp(at)))throw Error('不正な記録');entries=trim(new Map(Object.entries(data.seen)));
      }
    }catch(error){if(error.code!=='ENOENT')warn();}finally{await file?.close();}
    async function set(id,seen,at){
      if(typeof id!=='string'||!VALID_SLACK_ID.test(id)||typeof seen!=='boolean'||!isTimestamp(at))throw Error('「見た」の形が不正です');
      if(entries.has(id)===seen)return;
      const next=new Map(entries);if(seen)next.set(id,at);else next.delete(id);const limited=trim(next);
      await mkdir(directory,{recursive:true,mode:0o700});const info=await safe(),temp=join(directory,`.slack-seen-${randomUUID()}`);
      try{
        const file=await open(temp,'wx',0o600);try{await file.writeFile(JSON.stringify({version:1,seen:Object.fromEntries(limited)})+'\n');await file.sync();}finally{await file.close();}
        const current=await safe();if(current.dev!==info.dev||current.ino!==info.ino)throw Error('状態ディレクトリが差し替わりました');
        await rename(temp,join(directory,'slack-seen.json'));entries=limited;
      }finally{await unlink(temp).catch(()=>{});}
    }
    return {entries:()=>new Map(entries),set(id,seen,at){const result=pending.then(()=>set(id,seen,at));pending=result.catch(()=>{});return result;}};
  }catch{return null;}
}
