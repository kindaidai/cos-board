import {execFileSync} from 'node:child_process';
import {constants,openSync,closeSync,writeSync} from 'node:fs';
import {open,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {waitForAnswers} from '../../src/answer/wait.js';

const cosRoot=process.argv[2];
const fifos=Array.from({length:4},(_,i)=>join(cosRoot,'fifo-'+i));
execFileSync('mkfifo',fifos);
const readers=fifos.map(path=>open(path,'r'));
let timer;
try {
  const blocked=await Promise.race([lstat(cosRoot).then(()=>false),delay(200,true)]);
  let result={blocked};
  if(blocked){
    const wait=waitForAnswers({
      cosRoot,id:'DEMO-101',actor:{role:'lead',session:'lead-session'},ownerPid:process.pid,intervalMs:10
    },{alive:()=>true,processInfo:async()=>({start:'s',parent:1,command:'claude'})});
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve({timeout:true}),5000);});
    result={blocked,...await Promise.race([wait,timeout])};
  }
  writeSync(1,JSON.stringify(result)+'\n');
} finally {
  clearTimeout(timer);
  const writers=fifos.map(path=>openSync(path,constants.O_RDWR|constants.O_NONBLOCK));
  try {await Promise.all(readers.map(async reader=>(await reader).close()));}
  finally {writers.forEach(fd=>closeSync(fd));}
}
