#!/usr/bin/env node
import {readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {readRemoteConfig} from '../src/io/remote-config.js';
import {stateDirectory,tokenFilename} from '../src/io/token.js';

try {
  const args=process.argv.slice(2);
  if(args.length>1||args.some(arg=>arg!=='--revoke'))throw Error('使い方: bin/cos-board-pair [--revoke]');
  const remote=await readRemoteConfig();
  if(!remote)throw Error('リモート設定は無効です');
  const port=Number(process.env.COS_BOARD_PORT??4270),directory=stateDirectory();
  const path=join(directory,tokenFilename(port)),info=await lstat(path).catch(()=>null);
  if(!info?.isFile()||info.isSymbolicLink()||info.uid!==process.getuid()||(info.mode&0o777)!==0o600)throw Error('ボードの管理トークンを読めません。ボードを起動してください');
  const token=await readFile(path,'utf8');
  if(!/^[a-f0-9]{64}$/.test(token))throw Error('ボードの管理トークンが不正です');
  const url=`http://127.0.0.1:${port}`,revoke=args.includes('--revoke');
  let response;
  try{response=await fetch(url+(revoke?'/api/pair-revoke':'/api/pair-code'),{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token},body:'{}',signal:AbortSignal.timeout(5000)});}
  catch{throw Error('ボードに接続できません。ボードを起動してください');}
  if(response.status===404)throw Error('ボードのリモート設定は無効です');
  if(!response.ok)throw Error('ボードの管理操作に失敗しました。ボードと設定を確認してください');
  if(revoke)console.log('ブラウザ登録を解除しました');
  else {const value=await response.json();console.log(`${remote.origin}\nブラウザ登録コード: ${value.code}\n期限: ${value.expiresAt}`);}
} catch(error){
  console.error(error.message);
  if(process.argv.slice(2).includes('--revoke'))console.error('保存ファイル remote-browser-<port>.json（状態ディレクトリ）を手で消してください。消さないと再起動で登録が戻ります');
  process.exitCode=1;
}
