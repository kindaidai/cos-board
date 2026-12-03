import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {isIP} from 'node:net';
import {stateDirectory} from './token.js';
import {ensureRemoteDirectory} from './remote-browser.js';

export function normalizeRemote(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  try {
    if(typeof value.origin!=='string')return null;
    const url=new URL(value.origin),hostname=url.hostname.replace(/^\[|\]$/g,'');
    if(url.protocol!=='https:'||url.pathname!=='/'||url.search||url.hash||url.username||url.password||isIP(hostname)||hostname.toLowerCase()==='localhost')return null;
    if(!Array.isArray(value.logins)||value.logins.length<1||value.logins.length>8||!value.logins.every(login=>typeof login==='string'&&login.length>=1&&login.length<=254&&!/[\s,\p{Cc}]/u.test(login)))return null;
    const mode=value.mode===undefined?'view':value.mode;
    if(!['view','answer','operate'].includes(mode))return null;
    return {origin:url.origin,logins:value.logins.map(login=>login.toLowerCase()),mode};
  } catch {return null;}
}

export async function readRemoteConfig({env=process.env,home=homedir(),log=console.error}={}) {
  const path=env.COS_BOARD_CONFIG??join(env.XDG_CONFIG_HOME||join(home,'.config'),'cos-board','config.json');
  let config;
  try {config=JSON.parse(await readFile(path,'utf8'));}catch{return null;}
  if(!config||!Object.hasOwn(config,'remote'))return null;
  const remote=normalizeRemote(config.remote);
  if(!remote){log('リモート設定: 形式が不正です');return null;}
  try {await ensureRemoteDirectory(stateDirectory(env,home));}
  catch {log('リモート設定: state-dir を安全に使用できません');return null;}
  return remote;
}
