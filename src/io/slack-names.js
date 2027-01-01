import {constants} from 'node:fs';
import {lstat,mkdir,open,readFile,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {VALID_SLACK_NAME_ID,validSlackName} from '../contract.js';
import {keychain} from './keychain.js';

const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const invalidConfig='Slack の名前の設定: 不正な項目を除外しました';

export async function readSlackNamesConfig({env=process.env,home=homedir()}={}){
  const path=env.COS_BOARD_CONFIG??join(env.XDG_CONFIG_HOME||join(home,'.config'),'cos-board','config.json');
  const result={keychainService:null,names:{},reason:null};
  try{
    const config=JSON.parse(await readFile(path,'utf8')).slackNames;
    if(config===undefined)return result;
    if(!record(config))return {...result,reason:invalidConfig};
    const {keychainService,names={}}=config;
    if(typeof keychainService==='string'&&keychainService.trim())result.keychainService=keychainService;
    else if(keychainService!==undefined)result.reason=invalidConfig;
    if(!record(names))result.reason=invalidConfig;
    else for(const [id,name] of Object.entries(names)){
      if(VALID_SLACK_NAME_ID.test(id)&&validSlackName(name))result.names[id]=name;
      else result.reason=invalidConfig;
    }
  }catch(error){
    if(error.code!=='ENOENT')result.reason='Slack の名前の設定を読み取れません';
  }
  return result;
}

const maxBytes=1048576;
function trimEntries(entries){
  if(entries.size<=2000)return;
  const oldest=[...entries].sort((a,b)=>a[1].at-b[1].at).slice(0,-2000);
  for(const [id] of oldest)entries.delete(id);
}

async function inspect(path,uid,directory=false){
  const info=await lstat(path);
  if(info.uid!==uid||!(directory?info.isDirectory():info.isFile()))throw Error();
  return info;
}
function sameFile(a,b){
  if(a.dev!==b.dev||a.ino!==b.ino)throw Error();
}

async function loadEntries(directory,uid){
  await inspect(directory,uid,true);
  const path=join(directory,'slack-names.json');
  const info=await inspect(path,uid);
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const opened=await file.stat();
    sameFile(info,opened);
    if(!opened.isFile()||opened.uid!==uid||opened.size>maxBytes)throw Error();
    const buffer=Buffer.alloc(maxBytes+1);
    const {bytesRead}=await file.read(buffer,0,buffer.length,0);
    if(bytesRead>maxBytes)throw Error();
    const data=JSON.parse(buffer.subarray(0,bytesRead).toString('utf8'));
    if(data?.version!==1||!record(data.entries))throw Error();
    const entries=new Map();
    for(const [id,item] of Object.entries(data.entries)){
      if(!VALID_SLACK_NAME_ID.test(id)||!Number.isFinite(item?.at)||
        (item.name!==null&&!validSlackName(item.name)))throw Error();
      entries.set(id,{name:item.name,at:item.at});
    }
    trimEntries(entries);
    return entries;
  }finally{await file.close();}
}

async function saveEntries(directory,uid,entries){
  const json=JSON.stringify({version:1,entries:Object.fromEntries(entries)})+'\n';
  if(Buffer.byteLength(json)>maxBytes)throw Error();
  await mkdir(directory,{recursive:true,mode:0o700});
  const info=await inspect(directory,uid,true);
  const path=join(directory,'slack-names.json'),temp=join(directory,'.slack-names-'+randomUUID());
  const file=await open(temp,'wx',0o600);
  try{
    try{await file.writeFile(json);await file.sync();}finally{await file.close();}
    sameFile(info,await inspect(directory,uid,true));
    try{await inspect(path,uid);}catch(error){if(error.code!=='ENOENT')throw error;}
    await rename(temp,path);
  }finally{await unlink(temp).catch(()=>{});}
}

const authErrors=new Set(['invalid_auth','not_authed','account_inactive','token_revoked','token_expired']);
const idErrors=new Set(['user_not_found','users_not_found','user_not_visible','channel_not_found']);
const temporaryErrors=new Set(['internal_error','fatal_error','service_unavailable','request_timeout']);
const communicationFailure='通信または応答の読み取りに失敗しました';

function retryDelay(response){
  const seconds=Number(response.headers?.get('Retry-After'));
  return (Number.isFinite(seconds)&&seconds>0?seconds:60)*1000;
}

async function fetchName(fetch,token,id){
  const isUser=/^[UW]/.test(id);
  const url=new URL('https://slack.com/api/'+(isUser?'users.info':'conversations.info'));
  url.searchParams.set(isUser?'user':'channel',id);
  const response=await fetch(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+token}});
  if(response.status===429)return {retry:retryDelay(response)};
  if(!response.ok)throw Error();
  const data=await response.json();
  if(data?.ok===false){
    const {error}=data;
    return error==='ratelimited'?{error,retry:retryDelay(response)}:{error};
  }
  if(data?.ok!==true)throw Error();
  const user=data.user;
  const candidates=isUser?[user?.real_name,user?.profile?.real_name,user?.profile?.display_name,user?.name]:[data.channel?.name];
  return {name:candidates.map(v=>typeof v==='string'?v.trim():null).find(validSlackName)??null};
}

const day=86400000;
const delays=[30000,60000,120000,300000];

export async function createSlackNames({directory,config={},key=keychain,fetch=globalThis.fetch,
  now=Date.now,log=()=>{},uid=process.getuid()}={}){
  const {keychainService,names={}}=config;
  const enabled=Boolean(keychainService||Object.keys(names).length);
  const logged=new Set();
  function warn(reason,code){
    if(typeof code==='string'&&/^[a-z_]{1,40}$/.test(code))reason+=' ('+code+')';
    if(logged.has(reason))return;
    logged.add(reason);
    try{log('Slack の名前: '+reason);}catch{}
  }

  let entries=new Map();
  if(enabled){
    try{entries=await loadEntries(directory,uid);}
    catch(error){if(error.code!=='ENOENT')warn('控えを読めません');}
  }
  function lookup(ids){
    const result={};
    for(const id of ids){
      const name=Object.hasOwn(names,id)?names[id]:entries.get(id)?.name;
      if(VALID_SLACK_NAME_ID.test(id)&&validSlackName(name))result[id]=name;
    }
    return result;
  }

  let pending=null,lastStart=-Infinity,retryAt=0,failures=0;
  const skippedUntil=new Map();
  function pause(reason,code){
    retryAt=now()+delays[Math.min(failures++,delays.length-1)];
    warn(reason,code);
  }
  async function update(ids){
    let token;
    try{
      token=await key(keychainService);
      if(!token)throw Error();
    }catch{return pause('鍵を読めません');}
    let changed=false;
    try{
      for(const id of ids){
        const result=await fetchName(fetch,token,id);
        if(result.retry){
          retryAt=now()+result.retry;
          return warn('呼び出し回数の制限に達しました',result.error);
        }
        let name=result.name;
        if('error' in result){
          const {error}=result;
          if(authErrors.has(error))return pause('認証できません',error);
          if(temporaryErrors.has(error))return pause(communicationFailure,error);
          if(!idErrors.has(error)){
            // 権限の不足や知らない失敗で、ほかの ID の取得まで止めない。
            skippedUntil.set(id,now()+3600000);
            warn('名前の読み取りを断られました',error);
            continue;
          }
          warn('指定の ID の名前を取得できません',error);
          name=entries.get(id)?.name??null;
        }
        entries.set(id,{name,at:now()});
        changed=true;
      }
      failures=0;
    }catch{
      pause(communicationFailure);
    }finally{
      if(changed){
        trimEntries(entries);
        try{await saveEntries(directory,uid,entries);}catch{warn('控えを保存できません');}
      }
    }
  }

  function request(ids){
    if(!keychainService||pending)return;
    const at=now();
    if(at<retryAt||at-lastStart<5000)return;
    for(const [id,until] of skippedUntil)if(at>=until)skippedUntil.delete(id);
    const targets=new Set();
    for(const id of ids){
      if(!VALID_SLACK_NAME_ID.test(id)||id.startsWith('S')||Object.hasOwn(names,id))continue;
      if(skippedUntil.has(id))continue;
      const entry=entries.get(id);
      if(entry&&at-entry.at<(entry.name===null?day:7*day))continue;
      targets.add(id);
      if(targets.size===20)break;
    }
    if(!targets.size)return;
    lastStart=at;
    pending=Promise.resolve().then(()=>update(targets))
      .catch(()=>warn('取得処理に失敗しました'))
      .finally(()=>{pending=null;});
  }
  function resolve(ids){
    if(!enabled)return null;
    request(ids);
    return lookup(ids);
  }
  return {enabled,lookup,request,resolve,idle:()=>pending??Promise.resolve()};
}
