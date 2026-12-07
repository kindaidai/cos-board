#!/usr/bin/env node
// URLのフラグメントは子プロセスの引数に含めず、本人だけが読める一時HTMLを渡す。
import {tokenFilename} from '../src/io/token.js';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {cleanOpenFiles,openWithToken} from '../src/io/open-board.js';
const [directory,url]=process.argv.slice(2);
const controller=new AbortController();
const stop=signal=>{process.exitCode=signal==='SIGINT'?130:143;controller.abort();};
const onInt=()=>stop('SIGINT'),onTerm=()=>stop('SIGTERM');
process.once('SIGINT',onInt);process.once('SIGTERM',onTerm);
try {
  const port=Number(new URL(url).port|| (new URL(url).protocol==='https:'?443:80));
  const filename=tokenFilename(port);
  const info=await cleanOpenFiles(directory,port);
  const board=await (await fetch(url+'/api/board',{signal:controller.signal})).json();
  let token=null;
  if(board.settings?.answers==='on'&&info.isDirectory()&&!info.isSymbolicLink()&&info.uid===process.getuid()) {
    const value=await readFile(join(directory,filename),'utf8').catch(()=>null);
    if(/^[a-f0-9]{64}$/.test(value??''))token=value;
  }
  if(token){const current=await (await fetch(url+'/api/board',{headers:{'X-CoS-Board-Token':token},signal:controller.signal})).json();if(current.canWrite!==true)throw new Error('トークンが一致しません');}
  const command=process.env.COS_BOARD_OPEN_CMD||'open';
  if(!token)console.log('回答は無効です。通常の URL を開きます');
  await openWithToken({directory,url,token,command,signal:controller.signal});
} catch {
  if(!controller.signal.aborted){console.error('ブラウザを開けませんでした。bin/cos-board-up --open で開き直してください');process.exitCode=1;}
} finally {
  process.removeListener('SIGINT',onInt);process.removeListener('SIGTERM',onTerm);
}
