import {execFile} from 'node:child_process';

export function resolveGh({option,env=process.env}={}) {
  const path=option??env.COS_BOARD_GH??'gh';
  return path==='none'?null:path;
}
export function createGh({path='gh',env=process.env,timeoutMs=10000}={}) {
  return body=>new Promise(resolve=>{
    const child=execFile(path,['api','graphql','--hostname','github.com','--input','-'],
      {env:{...env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'},timeout:timeoutMs,maxBuffer:8*1024*1024},(error,stdout,stderr)=>{
        if(error?.killed)return resolve({kind:'timeout'});
        if(error&&typeof error.code!=='number')return resolve({kind:'missing'});
        resolve({kind:'exited',exitCode:error?.code??0,stdout,stderr});
      });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(body));
  });
}

export function createCompare({path='gh',env=process.env,timeoutMs=10000}={}){
  return endpoint=>new Promise((resolve,reject)=>{
    execFile(path,['api','--hostname','github.com','--method','GET',endpoint],
      {env:{...env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'},timeout:timeoutMs,maxBuffer:8*1024*1024},
      (error,stdout)=>{
        try{
          if(!error)return resolve(JSON.parse(stdout));
        }catch{}
        reject(Error('compare を読めません'));
      });
  });
}
