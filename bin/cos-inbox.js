#!/usr/bin/env node
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {putInbox,readInbox,doneInbox} from '../src/io/inbox.js';

async function main(args){
  let root=resolve(homedir(),'develop','.cos');
  if(args[0]==='--cos-root'){
    const path=args[1];
    if(!path||path.startsWith('--'))throw Error('置き場を指定してください');
    root=resolve(path.replace(/^~(?=\/|$)/,homedir()));
    args=args.slice(2);
  }
  const [command,key,file]=args;
  if(command==='put'&&args.length===3){
    console.log(await putInbox(root,key,resolve(file)));
  }else if(command==='list'&&args.length<=2){
    const {items,unreadable}=await readInbox(root,key);
    for(const item of items)console.log([item.key,item.name,item.title,item.kind].join('\t'));
    if(unreadable)throw Error('受け箱に読めない写しがあります');
  }else if(command==='done'&&args.length===3){
    await doneInbox(root,key,file);
  }else throw Error('usage: cos-inbox [--cos-root PATH] put <key> <file> | list [<key>] | done <key> <name>');
}

try{await main(process.argv.slice(2));}
catch(error){console.error(error.message);process.exitCode=2;}
