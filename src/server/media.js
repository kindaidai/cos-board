import {pairRequired,remoteForbidden} from './access.js';
import {checkPostHeaders,readJson} from './json.js';

const errors={
  invalid:[400,'パスが不正です'],
  unsupported:[400,'対応していない形式です'],
  outside:[403,'許可したフォルダの外です'],
  missing:[404,'ファイルが見つかりません'],
  too_large:[413,'画像は 8MB までです']
};
function reject(res,send,code) {
  const [status,error]=errors[code];
  return send(res,status,{error});
}

export async function mediaOpenRequest({req,res,access,permissions,media,send,log}) {
  if(!media)return send(res,404,{error:'見つかりません'});
  if(!permissions.operateMac)return send(res,403,remoteForbidden);
  if(checkPostHeaders({req,res,access,send})!==true)return;
  const body=await readJson({req,res,send,limit:4096});
  if(!body)return;
  const {input}=body;
  if(!input||typeof input!=='object'||!Object.hasOwn(input,'path')||Object.keys(input).length!==1)
    return reject(res,send,'invalid');
  const located=await media.locate(input.path);
  if(!located.ok)return reject(res,send,located.code);
  const result=await media.reveal(located);
  if(result.ok)return send(res,204);
  const error=result.reason==='timeout'?'Finder の応答がありません':'Finder で開けませんでした';
  log(error);
  return send(res,502,{error});
}

export async function mediaFileRequest({req,res,searchParams,permissions,media,send}) {
  if(!permissions.read)return send(res,401,pairRequired);
  if(!media)return send(res,404,{error:'見つかりません'});
  const site=req.headers['sec-fetch-site'];
  if(site!==undefined && site!=='same-origin' && site!=='none')return send(res,403,{error:'別サイトからは表示できません'});
  if(searchParams.size!==1||!searchParams.has('path'))return reject(res,send,'invalid');
  const located=await media.locate(searchParams.get('path'));
  if(!located.ok)return reject(res,send,located.code);
  if(located.kind!=='image')return send(res,415,{error:'画像だけ表示できます'});
  const result=await media.read(located);
  if(!result.ok)return reject(res,send,result.code);
  return send(res,200,result.bytes,located.type);
}
