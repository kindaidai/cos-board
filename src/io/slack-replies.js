import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {thread,slackTimestamp} from '../waits/log.js';

async function keychain(service){
  const {stdout}=await promisify(execFile)('/usr/bin/security',
    ['find-generic-password','-s',service,'-w'],{timeout:10000});
  return stdout.trim();
}

async function replies(fetch,token,params){
  const url=new URL('https://slack.com/api/conversations.replies');
  url.search=new URLSearchParams(params);
  const response=await fetch(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+token}});
  if(response.status===429)return {retry:Math.max(1,Number(response.headers.get('Retry-After'))||60)};
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!data.ok || !Array.isArray(data.messages))throw Error();
  const messages=[];
  for(const m of data.messages){
    if(!m.user || m.bot_id || m.bot_profile || m.subtype==='bot_message')continue;
    if(!/^[UW][A-Z0-9]+$/.test(m.user) || !/^\d{10}\.\d{6}$/.test(m.ts))throw Error();
    messages.push({user:m.user,ts:m.ts});
  }
  return {messages,cursor:data.response_metadata?.next_cursor,more:data.has_more};
}

export async function readThreads({open,tasks,facts,slack,limits,now,available,failed},
  {key=keychain,fetch=globalThis.fetch,sleep=delay}){
  const targets=new Map();
  for(const w of open){
    if(w.kind!=='slack-reply' || tasks.some(t=>t.id===w.task))continue;
    const id=thread(w.url).key;
    const oldest=slackTimestamp(w.since);
    if(!targets.has(id) || oldest<targets.get(id))targets.set(id,oldest);
  }
  const threads=facts.threads={...facts.threads};
  if(!targets.size || !available() || now()<facts.retryAt || !limits.slackCallsPerRun)return;
  let token;
  try{if(slack.selfUserId)token=await key(slack.keychainService);}catch{}
  if(!token){
    for(const id of targets.keys())threads[id]=failed(threads[id],'Slack の認証設定を確認してください',now());
    return;
  }
  let calls=0;
  const age=id=>threads[id]?.attempt??0;
  for(const id of [...targets.keys()].sort((a,b)=>age(a)-age(b))){
    const [channel,ts]=id.split(':');
    const params={channel,ts,oldest:targets.get(id),limit:'200'};
    const messages=[];
    for(let page=0;page<2;page++){
      if(!available() || calls>=limits.slackCallsPerRun)return;
      if(calls)await sleep(1200);
      if(!available())return;
      calls++;
      let result;
      try{result=await replies(fetch,token,params);}
      catch{
        threads[id]=failed(threads[id],'スレッドを読めません',now());
        break;
      }
      if(result.retry){
        facts.retryAt=now()+result.retry*1000;
        threads[id]=failed(threads[id],'Slack 回数制限',now());
        return;
      }
      messages.push(...result.messages);
      if(!result.more && !result.cursor){
        threads[id]={okAt:now(),attempt:now(),messages,oldest:params.oldest};
        break;
      }
      threads[id]=failed(threads[id],'返信が多い',now());
      if(!result.cursor)break;
      params.cursor=result.cursor;
    }
  }
}
