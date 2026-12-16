import {link,lstat,mkdir,open,unlink} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {listSafe,readSafe} from './read-sources.js';

const validKey=/^[a-z0-9][a-z0-9-]{0,63}$/;
const copyName=/^\d{8}T\d{6}Z-([^/\x00-\x1f\x7f-\x9f\u2028\u2029]+)$/u;
const limit={maxBytes:1048576};

function checkKey(key){
  if(!validKey.test(key))throw Error('key が不正です');
}

async function names(root,parts){
  const list=await listSafe(root,parts);
  if(list.kind==='error')throw Error(list.reason);
  return list.kind==='missing'?[]:list.names.sort();
}

function metadata(text){
  const clean=value=>(value??'').trim().replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/gu,' ');
  return {title:clean(/^- 題:(.*)$/m.exec(text)?.[1]),kind:clean(/^- 種類:(.*)$/m.exec(text)?.[1])};
}

/** @returns {Promise<{items:import('../contract.js').InboxItem[],unreadable:boolean}>} */
export async function readInbox(root,key){
  if(key!==undefined)checkKey(key);
  const keys=key?[key]:(await names(root,['inbox'])).filter(k=>validKey.test(k));
  const items=[];
  let unreadable=false;
  for(const k of keys){
    const parts=['inbox',k];
    let files;
    try{files=await names(root,parts);}catch{unreadable=true;continue;}
    for(const name of files){
      if(!copyName.test(name))continue;
      const source=await readSafe(root,parts,name,limit);
      if(source.kind==='missing')continue; // 一覧取得後に done へ移動
      if(source.kind!=='text'){unreadable=true;continue;}
      items.push({key:k,name,...metadata(source.text)});
    }
  }
  return {items,unreadable};
}

async function directory(root,parts){
  let path=root;
  for(const part of ['',...parts]){
    path=join(path,part);
    try{await mkdir(path,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
    if(!(await lstat(path)).isDirectory())throw Error('受け箱のディレクトリが不正です');
  }
  return path;
}

function readBytes(root,parts,name){
  return readSafe(root,parts,name,{...limit,raw:true});
}

async function requireBytes(root,parts,name){
  const source=await readBytes(root,parts,name);
  if(source.kind!=='bytes')throw Error(source.reason??'ファイルがありません');
  return source.bytes;
}

function timestamp(ms){
  return new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g,'');
}

async function linkIfAbsent(source,target){
  try{await link(source,target);return true;}
  catch(error){if(error.code==='EEXIST')return false;throw error;}
}

export async function putInbox(root,key,path){
  checkKey(key);
  const original=basename(path);
  if(!original||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(original))throw Error('ファイル名が不正です');
  const data=await requireBytes(dirname(path),[],original);
  const parts=['inbox',key],dir=await directory(root,parts);
  for(;;){
    const stamp=timestamp(Date.now());
    const name=stamp+'-'+original;
    // 同じ秒の書き込みは一時ファイルの排他作成で直列化する。
    const temp=join(dir,'.put-'+stamp);
    let file;
    try{file=await open(temp,'wx',0o600);}
    catch(error){if(error.code!=='EEXIST')throw error;await delay(50);continue;}
    try{
      const pending=await names(root,parts);
      for(const existing of pending){
        if(copyName.exec(existing)?.[1]!==original)continue;
        const source=await readBytes(root,parts,existing);
        if(source.kind==='bytes'&&data.equals(source.bytes))return join(dir,existing);
      }
      // 同秒の別内容や処理済みの写しを上書きしない。
      if(!(await names(root,[...parts,'done'])).includes(name)){
        await file.writeFile(data);
        await file.sync();
        const target=join(dir,name);
        if(await linkIfAbsent(temp,target))return target;
      }
    }finally{
      try{await file.close();}finally{await unlink(temp);}
    }
    await delay(1000-Date.now()%1000);
  }
}

export async function doneInbox(root,key,name){
  checkKey(key);
  const original=copyName.exec(name)?.[1];
  if(!original)throw Error('写しの名前が不正です');
  const parts=['inbox',key];
  await requireBytes(root,parts,name);
  const done=await directory(root,[...parts,'done']);
  const source=join(root,...parts,name);
  let candidate=name,ms=Date.now();
  while(!await linkIfAbsent(source,join(done,candidate))){
    candidate=timestamp(ms)+'-'+original;
    ms+=1000;
  }
  await unlink(source);
}
