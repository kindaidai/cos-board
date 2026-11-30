import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {validTicketBase} from '../parse/ticket.js';
export async function readTicketConfig({env=process.env,home=homedir()}={}) {
  const path=env.COS_BOARD_CONFIG??join(env.XDG_CONFIG_HOME||join(home,'.config'),'cos-board','config.json');
  try {
    const value=JSON.parse(await readFile(path,'utf8'));
    if(!value||Array.isArray(value)||!validTicketBase(value.ticketBaseUrl))return {base:null,reason:'チケット設定: 形式が不正です'};
    return {base:value.ticketBaseUrl,reason:null};
  }catch{return {base:null,reason:'チケット設定: ファイルが無いか読み取れません'};}
}
