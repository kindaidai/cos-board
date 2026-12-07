import {lstat,readdir,unlink,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout} from 'node:timers/promises';
const run=promisify(execFile);

export async function cleanOpenFiles(directory,port,onCleanupError=()=>{}) {
  const pattern=new RegExp(`^open-${port}-[a-f0-9]+\\.html$`);
  const info=await lstat(directory);
  if(info.isDirectory()&&!info.isSymbolicLink()&&info.uid===process.getuid()) {
    for(const name of await readdir(directory))if(pattern.test(name)){const path=join(directory,name),file=await lstat(path).catch(()=>null);if(file?.isFile()&&!file.isSymbolicLink()&&Date.now()-file.mtimeMs>60000)await unlink(path).catch(()=>onCleanupError());}
  }
  return info;
}

/** onOpened runs after the opener succeeds; the promise settles after cleanup. */
export async function openWithToken({directory,url,token,command=process.env.COS_BOARD_OPEN_CMD||'open',signal,cleanupDelay=5000,commandTimeout=0,killSignal='SIGTERM',onOpened=()=>{},onCleanupError=()=>{}}) {
  let temporary;
  try {
    if(!token){await run(command,[url],{signal,timeout:commandTimeout,killSignal});onOpened();return;}
    const target=new URL(url),port=Number(target.port||(target.protocol==='https:'?443:80));
    temporary=join(directory,`open-${port}-${randomBytes(16).toString('hex')}.html`);
    const destination=(url+'/#token='+token).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    await writeFile(temporary,`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${destination}">`,{mode:0o600,flag:'wx'});
    await run(command,[temporary],{signal,timeout:commandTimeout,killSignal});
    onOpened();
    await setTimeout(cleanupDelay,undefined,{signal});
  } finally {
    if(temporary)await unlink(temporary).catch(()=>onCleanupError());
  }
}
