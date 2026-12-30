import {readFile,realpath,stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mediaType} from '../../public/media-paths.js';
import {LIMITS} from '../contract.js';
import {readSafe} from './read-sources.js';

const controls=/\p{Cc}/u;
const expand=(path,home)=>path.startsWith('~/')?join(home,path.slice(2)):path;
const below=(path,root)=>path.startsWith(root+'/');

export async function readMediaConfig({env=process.env,home=homedir()}={}) {
  const path=env.COS_BOARD_CONFIG??join(env.XDG_CONFIG_HOME||join(home,'.config'),'cos-board','config.json');
  try {
    const {mediaRoots=[]}=JSON.parse(await readFile(path,'utf8'));
    if(!Array.isArray(mediaRoots))return {roots:[],reason:'画像設定: mediaRoots は配列で指定してください'};
    const roots=mediaRoots.filter(p=>typeof p==='string' && !controls.test(p) && (isAbsolute(p)||p.startsWith('~/'))).slice(0,8);
    return {roots,reason:roots.length===mediaRoots.length?null:'画像設定: 不正な項目または 8 件を超えた項目を除外しました'};
  } catch(error) {
    return {roots:[],reason:error.code==='ENOENT'?null:'画像設定を読み取れません'};
  }
}

// macOS の別名（/System/Volumes/Data/Users など）は文字列では見分けられないので、実体（dev・ino）で比べる。
async function holdsHome(real,realHome) {
  const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
  const target=await stat(realHome,{bigint:true}).catch(()=>null);
  if(!target)return false;
  const parts=realHome.split('/').filter(Boolean);
  for(let i=parts.length;i>=0;i--) {
    const info=await stat(join(real,...parts.slice(i)),{bigint:true}).catch(()=>null);
    if(info&&same(info,target))return true;
  }
  return false;
}

export async function resolveMediaRoots({cosRoot,configured,home=homedir(),log=console.error}) {
  const roots=[];
  const realHome=await realpath(home).catch(()=>resolve(home));
  for(const path of [cosRoot,...configured]) {
    const given=resolve(expand(path,home));
    try {
      const real=await realpath(given);
      if(real==='/' || real===realHome || below(realHome,real) || await holdsHome(real,realHome))log('画像設定: 範囲が広すぎるフォルダを除外しました');
      else if(!(await stat(real)).isDirectory())log('画像設定: フォルダ以外を除外しました');
      else roots.push({given,real});
    } catch { log('画像設定: 確認できないフォルダを除外しました'); }
  }
  return roots;
}

const failure=code=>({ok:false,code});

export function createMediaFiles({roots,home=homedir(),execFile,timeoutMs=2000}) {
  async function locate(input) {
    if(typeof input!=='string'||!input.length||input.length>1024||controls.test(input))return failure('invalid');
    let path;
    try {
      path=/^file:\/\//i.test(input)?fileURLToPath(input):expand(input,home);
    } catch { return failure('invalid'); }
    if(controls.test(path)||!isAbsolute(path))return failure('invalid');
    path=resolve(path);
    if(!mediaType(path))return failure('unsupported');
    // 範囲外の存在を調べず、リンクを解決した後にも範囲と種類を検査する。
    if(!roots.some(({given,real})=>below(path,given)||below(path,real)))return failure('outside');
    try {
      path=await realpath(path);
      const root=roots.find(({real})=>below(path,real))?.real;
      if(!root)return failure('outside');
      const media=mediaType(path);
      if(!media)return failure('unsupported');
      const info=await stat(path);
      if(!info.isFile())return failure('missing');
      return {ok:true,path,root,...media,size:info.size};
    } catch { return failure('missing'); }
  }

  function reveal({path}) {
    return new Promise(done=>{
      execFile('open',['-R',path],{timeout:timeoutMs,killSignal:'SIGKILL'},error=>{
        if(!error)return done({ok:true});
        done({ok:false,reason:error.killed||error.signal==='SIGKILL'?'timeout':'failed'});
      });
    }).catch(()=>({ok:false,reason:'failed'}));
  }

  async function read({path,root,size}) {
    if(size>LIMITS.mediaBytes)return failure('too_large');
    const directories=relative(root,path).split('/');
    const filename=directories.pop();
    const result=await readSafe(root,directories,filename,{maxBytes:LIMITS.mediaBytes,raw:true});
    return result.kind==='bytes'?{ok:true,bytes:result.bytes}:failure('missing');
  }

  return {locate,reveal,read};
}
