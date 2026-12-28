#!/usr/bin/env node
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {runRelay} from '../src/relay/operations.js';

const args=process.argv.slice(2);
let root=resolve(homedir(),'develop','.cos');
if(args[0]==='--cos-root'){
 if(!args[1]||args[1].startsWith('--')){
  console.error('置き場を指定してください');
  process.exit(2);
 }
 root=resolve(args[1].replace(/^~(?=\/|$)/,homedir()));
 args.splice(0,2);
}
try{
 const {code,stdout,stderr}=await runRelay(root,args,process.env.CLAUDE_CODE_SESSION_ID);
 if(stdout)process.stdout.write(stdout);
 if(stderr)console.error(stderr);
 process.exitCode=code;
}catch(error){
 console.error(error.message);
 process.exitCode=5;
}
