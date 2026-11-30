import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {validTicketBase} from '../parse/ticket.js';
import {validPrBase} from '../parse/pr.js';
export async function readTicketConfig({env=process.env,home=homedir()}={}) {
  const path=env.COS_BOARD_CONFIG??join(env.XDG_CONFIG_HOME||join(home,'.config'),'cos-board','config.json');
  try {
    const value=JSON.parse(await readFile(path,'utf8'));
    const prRepos={};
    let prReason=null;
    if(value && Object.hasOwn(value,'prRepos')) {
      if(!value.prRepos || typeof value.prRepos!=='object' || Array.isArray(value.prRepos))prReason='PR設定: 形式が不正です';
      else for(const [name,base] of Object.entries(value.prRepos)) {
        if(!name || /[#\s]/.test(name) || !validPrBase(base))prReason='PR設定: 不正な項目を除外しました';
        else Object.defineProperty(prRepos,name,{value:base,enumerable:true});
      }
    }
    if(!value||Array.isArray(value)||!validTicketBase(value.ticketBaseUrl))return {base:null,reason:'チケット設定: 形式が不正です',prRepos,prReason};
    return {base:value.ticketBaseUrl,reason:null,prRepos,prReason};
  }catch{return {base:null,reason:'チケット設定: ファイルが無いか読み取れません',prRepos:{},prReason:null};}
}
