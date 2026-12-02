import {browserCookie} from '../io/remote-browser.js';

import {checkPostHeaders,readJson} from './json.js';

export async function pairRequest({req,res,path,access,permissions,remote,registry,codes,send,log,now}) {
  const audit=result=>log(`${new Date(now()).toISOString()} pair ${result}`);
  const missing=()=>send(res,404,{error:'見つかりません'});
  if(path!=='/api/pair'){
    if(!remote||access.via!=='local')return missing();
    if(!checkPostHeaders({req,res,access,send}))return;
    if(!permissions.admin)return send(res,403,{error:'トークンが不正です'});
    if(path==='/api/pair-code')return send(res,200,codes.issue());
    codes.clear();
    const deletion=registry.revoke();
    audit('revoke');
    try{await deletion;return send(res,204);}catch{return send(res,500,{error:'登録を消せませんでした'});}
  }
  if(access.via!=='remote')return missing();
  if(!checkPostHeaders({req,res,access,send}))return;
  const body=await readJson({req,res,send,limit:256});if(!body)return;
  // 照合と消費は同期関数。保存の await より前にコードを消す。
  if(!codes.consume(body.input?.code)){
    audit('failed');return send(res,403,{code:'pair_failed',error:'コードが違うか、期限が切れています'});
  }
  let credential;
  try{credential=await registry.register();}catch{return send(res,500,{error:'保存先を確認してください'});}
  res.setHeader('Set-Cookie',`${browserCookie}=${credential}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000`);
  audit('ok');return send(res,204);
}
