import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {mkdir,lstat,open,rename,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';

export const browserCookie='__Host-cos-board-browser';
const hex=/^[a-f0-9]{64}$/;
const hash=value=>createHash('sha256').update(value).digest('hex');
const lifetime=30*86400000;
export async function ensureRemoteDirectory(directory,{uid=process.getuid()}={}) {
  await mkdir(directory,{recursive:true,mode:0o700});
  const info=await lstat(directory);
  if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid||(info.mode&0o077)!==0)throw Error('state-dir を安全に使用できません');
}

export async function createBrowserRegistry({directory,port,origin,cosRoot,now=Date.now,log=console.error,uid=process.getuid()}) {
  await ensureRemoteDirectory(directory,{uid});
  const path=join(directory,`remote-browser-${port}.json`),instance=hash(resolve(cosRoot));
  let registration=null,queue=Promise.resolve(),generation=0;
  try {
    const info=await lstat(path);
    if(!info.isFile()||info.isSymbolicLink()||info.uid!==uid||(info.mode&0o777)!==0o600||info.size>4096)throw Error();
    const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
    let value;
    try {
      const current=await file.stat();
      if(current.ino!==info.ino||current.dev!==info.dev)throw Error();
      value=JSON.parse(await file.readFile('utf8'));
    } finally {await file.close();}
    if(value?.version!==1||!hex.test(value.credentialHash)||value.origin!==origin||value.instance!==instance||!Number.isFinite(Date.parse(value.createdAt))||!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)-Date.parse(value.createdAt)!==lifetime)throw Error();
    registration=value;
  } catch(error) {
    if(error.code!=='ENOENT')log('ブラウザ登録: 保存を使用できません');
  }
  // 保存と削除の順番を保ち、失効中の保存がメモリの登録を復活させない。
  function serialize(operation){const result=queue.then(operation);queue=result.catch(()=>{});return result;}
  return {
    matches(cookie){
      if(!registration||now()>=Date.parse(registration.expiresAt)||typeof cookie!=='string')return false;
      const values=cookie.split(';').map(part=>part.trim()).filter(part=>part.split('=')[0]===browserCookie);
      if(values.length!==1)return false;
      const value=values[0].slice(browserCookie.length+1);
      return hex.test(value)&&timingSafeEqual(Buffer.from(hash(value),'hex'),Buffer.from(registration.credentialHash,'hex'));
    },
    register(){
      const version=++generation;
      return serialize(async()=>{
        const credential=randomBytes(32).toString('hex');
        const issuedAt=now(),record={version:1,credentialHash:hash(credential),createdAt:new Date(issuedAt).toISOString(),expiresAt:new Date(issuedAt+lifetime).toISOString(),origin,instance};
        const temporary=join(directory,`.remote-browser-${port}-${randomBytes(16).toString('hex')}`);
        try {
          await ensureRemoteDirectory(directory,{uid});
          const file=await open(temporary,'wx',0o600);
          try {await file.writeFile(JSON.stringify(record));await file.sync();}finally{await file.close();}
          await rename(temporary,path);
          if(version===generation)registration=record;
          return credential;
        } finally {await unlink(temporary).catch(()=>{});}
      });
    },
    revoke(){
      ++generation;registration=null;
      return serialize(async()=>{await ensureRemoteDirectory(directory,{uid});await unlink(path).catch(error=>{if(error.code!=='ENOENT')throw error;});});
    },
  };
}
