import {randomBytes} from 'node:crypto';
import {mkdir,lstat,open,rename,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';

export function stateDirectory(env=process.env, home=homedir()) {
  return resolve(env.COS_BOARD_STATE_DIR || join(env.XDG_STATE_HOME || join(home,'.local','state'),'cos-board'));
}

export function tokenFilename(port) {
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('トークンのポートが不正です');
  return `token-${port}`;
}

export async function createToken(directory,{port=4270,uid=process.getuid()}={}) {
  let temporary;
  try {
    const filename=tokenFilename(port);
    await mkdir(directory,{recursive:true,mode:0o700});
    const info=await lstat(directory);
    if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid)throw new Error('state-dir の種類または所有者が不正です');
    const token=randomBytes(32).toString('hex');
    temporary=join(directory,`.token-${port}-${randomBytes(16).toString('hex')}`);
    const file=await open(temporary,'wx',0o600);
    try{await file.writeFile(token);await file.sync();}finally{await file.close();}
    await rename(temporary,join(directory,filename));
    temporary=null;
    return {enabled:true,token};
  } catch {
    return {enabled:false,reason:'回答を無効にしました: state-dir を安全に使用できません'};
  } finally {
    if(temporary)await unlink(temporary).catch(()=>{});
  }
}
