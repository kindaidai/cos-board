#!/usr/bin/env node
import {spawn} from 'node:child_process';import {access,open} from 'node:fs/promises';import {constants} from 'node:fs';import {join,isAbsolute} from 'node:path';import {parseWorkKey,workKey,commandSha256} from '../src/answer/work-run.js';import {checkWorkDirectory,readWorkJson,readWorkRetired} from '../src/io/work-run-ledger.js';import {validateWorkRunRecord} from '../src/contract.js';
async function run(){
 const [directory,key,...extra]=process.argv.slice(2);if(extra.length||!parseWorkKey(key)||!isAbsolute(directory??''))return 2;
 let record;try{await checkWorkDirectory(directory);if(await readWorkRetired(directory,key))return 2;record=await readWorkJson(directory,key+'.json');if(!validateWorkRunRecord(record)||workKey(record)!==key||record.notStarted||commandSha256(record.command)!==record.commandSha256)return 2;}catch{return 2;}
 async function writeOnce(suffix,value){const file=await open(join(directory,key+suffix),'wx',0o600);try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync();}finally{await file.close();}}
 try{await writeOnce('.start.json',{pid:process.pid,at:new Date().toISOString()});}catch{return 2;}
 console.log(`${record.taskId} 問い ${record.ask}\n${record.command}`);
 let shell='/bin/zsh';try{await access(shell,constants.X_OK);}catch{shell='/bin/sh';}
 // Keep the terminal descriptors: execFile always creates pipes. Only the runner uses spawn.
 const ignore=()=>{};process.on('SIGINT',ignore);
 const result=await new Promise(resolve=>{let child;try{child=spawn(shell,['-c',record.command],{stdio:'inherit',cwd:record.cwd});}catch{return resolve({code:127,signal:null});}child.once('error',()=>resolve({code:127,signal:null}));child.once('exit',(code,signal)=>resolve({code,signal}));});
 try{await writeOnce('.exit.json',{...result,at:new Date().toISOString()});}catch{console.error('終了の記録を書けませんでした');return 2;}finally{process.removeListener('SIGINT',ignore);}
 const code=result.code??(result.signal==='SIGINT'?130:result.signal==='SIGTERM'?143:1);console.log(`終了コード ${code}`);return code;
}
try{process.exitCode=await run();}catch{console.error('実行記録を確認してください');process.exitCode=2;}
