#!/usr/bin/env node
// URLのフラグメントは子プロセスの引数に含めず、本人だけが読める一時HTMLを渡す。
import {tokenFilename} from '../src/io/token.js';
import {readFile,writeFile,unlink,lstat,readdir} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout} from 'node:timers/promises';
const run=promisify(execFile);
const [directory,url]=process.argv.slice(2);
let temporary;
const controller=new AbortController();
const stop=signal=>{process.exitCode=signal==='SIGINT'?130:143;controller.abort();};
const onInt=()=>stop('SIGINT'),onTerm=()=>stop('SIGTERM');
process.once('SIGINT',onInt);process.once('SIGTERM',onTerm);
try {
  const port=Number(new URL(url).port|| (new URL(url).protocol==='https:'?443:80));
  const filename=tokenFilename(port);
  const temporaryPattern=new RegExp(`^open-${port}-[a-f0-9]+\\.html$`);
  const info=await lstat(directory);
  if(info.isDirectory()&&!info.isSymbolicLink()&&info.uid===process.getuid()) {
    for(const name of await readdir(directory))if(temporaryPattern.test(name)){const path=join(directory,name),file=await lstat(path).catch(()=>null);if(file?.isFile()&&!file.isSymbolicLink()&&Date.now()-file.mtimeMs>60000)await unlink(path).catch(()=>{});}
  }
  const board=await (await fetch(url+'/api/board',{signal:controller.signal})).json();
  let token=null;
  if(board.settings?.answers==='on'&&info.isDirectory()&&!info.isSymbolicLink()&&info.uid===process.getuid()) {
    const value=await readFile(join(directory,filename),'utf8').catch(()=>null);
    if(/^[a-f0-9]{64}$/.test(value??''))token=value;
  }
  if(token){const current=await (await fetch(url+'/api/board',{headers:{'X-CoS-Board-Token':token},signal:controller.signal})).json();if(current.canWrite!==true)throw new Error('トークンが一致しません');}
  const command=process.env.COS_BOARD_OPEN_CMD||'open';
  if(!token){console.log('回答は無効です。通常の URL を開きます');await run(command,[url],{signal:controller.signal});}
  else {
    temporary=join(directory,`open-${port}-${randomBytes(16).toString('hex')}.html`);
    // url はランチャーが整数ポートから組み立てる。念のため属性をエスケープする。
    const destination=(url+'/#token='+token).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    await writeFile(temporary,`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${destination}">`,{mode:0o600,flag:'wx'});
    await run(command,[temporary],{signal:controller.signal});
    await setTimeout(5000,undefined,{signal:controller.signal});
  }
} catch {
  if(!controller.signal.aborted){console.error('ブラウザを開けませんでした。bin/cos-board-up --open で開き直してください');process.exitCode=1;}
} finally {
  process.removeListener('SIGINT',onInt);process.removeListener('SIGTERM',onTerm);
  if(temporary)await unlink(temporary).catch(()=>{});
}
