import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {syncFs} from '../io/fs-backend.js';
import {join,basename} from 'node:path';
import {setTimeout as delay,setImmediate as yieldToLoop} from 'node:timers/promises';
import {checkWritable,readHeartbeat,readAskRecords} from './store.js';
import {askState} from './state.js';
import {identifyActor} from './operations.js';
import {listSafe,readSafe} from '../io/read-sources.js';
import {ANSWER,validateAnswerRecord} from '../contract.js';
const exec=promisify(execFile);
async function processInfo(pid) {
  const [{stdout:identity},{stdout:start}]=await Promise.all([exec('ps',['-o','ppid=,comm=','-p',String(pid)]),exec('ps',['-o','lstart=','-p',String(pid)])]);
  const match=/^\s*(\d+)\s+(.+?)\s*$/.exec(identity);
  if(!match||!start.trim())throw new Error('持ち主のプロセス情報を読めません');
  return {parent:Number(match[1]),command:match[2],start:start.trim()};
}
const alive=pid=>{try {process.kill(pid,0);return true;}catch{return false;}};
export const receipt=(n,answerId)=>`ask/${n}.md の答えを受領（${answerId.slice(0,8)}）`;
export function nextSteps(id,n,answerId){return `# 次に: cos-answer ack ${id} ${n} を実行し、終了コード 0 のときだけ進む。未回答の問いが残っていれば cos-answer wait ${id} を裏で走らせ直してから、答えの適用を始める。受領の報告: ${receipt(n,answerId)}。適用後に cos-answer applied ${id} ${n}\n`;}
async function heartbeatWrite(fs,dir,value) {
  const temp=join(dir,`.tmp-${process.pid}-${randomUUID()}`);
  try {const file=await fs.open(temp,'wx',0o600);try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync();}finally{await file.close();}await fs.rename(temp,join(dir,'wait.json'));}
  finally {await fs.unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
export async function waitForAnswers(args,deps={}) {
  const info=deps.processInfo??processInfo,isAlive=deps.alive??alive;
  const fs=deps.fs??syncFs;
  const stopped=()=>({code:7,stdout:'',reason:'待ち受けを停止しました。答えは受け取っていません。問いが残っていれば走らせ直してください'});
  const fail=reason=>args.signal?.aborted?stopped():({code:6,reason,stdout:''});
  if(args.signal?.aborted)return stopped();
  let dir,ownerPid=args.ownerPid,ownerStart,identity,leadSession;
  const owner=randomUUID(),startedAt=new Date().toISOString();
  try {
    dir=await checkWritable(args.cosRoot,args.id,{fs});
    if(args.actor?.role!=='lead'||(await identifyActor(args.cosRoot,args.id,args.actor.session,{fs})).role!=='lead')return {code:4,reason:'主担当だけが待ち受けできます',stdout:''};
    const lead=await readSafe(args.cosRoot,['tasks',args.id],'lead',{throwIOErrors:true,fs});
    if(lead.kind!=='text')return fail('起動時の主担当を読めません');
    leadSession=lead.text.split(/\r?\n/)[0].trim();
    if(leadSession!==args.actor.session)return fail('起動時に主担当が変わりました');
    if(!ownerPid){
      let pid=process.ppid;
      for(let i=0;i<6&&pid>0;i++){const p=await info(pid);if(basename(p.command)==='claude'){ownerPid=pid;ownerStart=p.start;break;}pid=p.parent;}
      if(!ownerPid)return fail('祖先 6 段に持ち主の claude が見つかりません。--owner-pid を指定してください');
    }
    ownerStart??=(await info(ownerPid)).start;
    identity=await fs.lstat(join(args.cosRoot,'tasks',args.id));
  }catch(error){return fail('待ち受けを起動できません: '+error.message);}
  let count=0,lastWrite=-Infinity;
  const failures={process:0,directory:0,records:0,heartbeat:0};
  const pause=async()=>{try{await delay(args.intervalMs??1000,undefined,{signal:args.signal});}catch(error){if(error.name!=='AbortError')throw error;}};
  const failed=(kind,error,label)=>{
    failures[kind]++;
    return failures[kind]>=5?fail(`${label}に連続 5 回失敗しました: ${error.message}`):null;
  };
  const removeOwn=async()=>{
    // 同じ tasks 内の名前変更でも、元の inode と自分の owner を両方確かめる。
    const listing=await listSafe(args.cosRoot,['tasks'],{throwIOErrors:true,fs});
    if(listing.kind==='error')throw new Error(listing.reason);
    if(listing.kind!=='list')return;
    for(const name of listing.names){
      const path=join(args.cosRoot,'tasks',name);
      let info;try{info=await fs.lstat(path);}catch(error){if(error.code==='ENOENT')continue;throw error;}
      if(!info.isDirectory()||info.isSymbolicLink()||info.ino!==identity.ino||info.dev!==identity.dev)continue;
      const source=await readSafe(args.cosRoot,['tasks',name,'ask'],'wait.json',{maxBytes:ANSWER.limits.bytes,throwIOErrors:true,fs});
      if(source.kind==='error')throw new Error(source.reason);
      if(source.kind!=='text')return;
      let value;try{value=JSON.parse(source.text);}catch{return;}
      if(validateAnswerRecord(value,'wait')&&value.owner===owner)await fs.unlink(join(path,'ask','wait.json')).catch(e=>{if(e.code!=='ENOENT')throw e;});
      return;
    }
  };
  try {
    while(!args.signal?.aborted) {
      const now=Date.now();let current;
      if(!isAlive(ownerPid))return fail('持ち主のプロセスが終了しました');
      try {
        current=await fs.lstat(join(args.cosRoot,'tasks',args.id));
        if(current.ino!==identity.ino||current.dev!==identity.dev||!current.isDirectory()||current.isSymbolicLink())return fail('タスクのディレクトリが変わりました');
        await checkWritable(args.cosRoot,args.id,{fs});
        failures.directory=0;
      }catch(error){
        if(error.code==='ENOENT')return fail('タスクのディレクトリがありません');
        if(!error.code)return fail('タスクのディレクトリを検査できません: '+error.message);
        const result=failed('directory',error,'タスクのディレクトリの検査');
        if(result)return result;
        await pause();continue;
      }
      if(count++%5===0){
        try {
          if((await info(ownerPid)).start!==ownerStart)return fail('持ち主のプロセスが変わりました');
          failures.process=0;
        }catch(error){
          const result=failed('process',error,'持ち主のプロセスの点検');
          if(result)return result;
        }
      }
      let heartbeat,records;
      try {
        const lead=await readSafe(args.cosRoot,['tasks',args.id],'lead',{throwIOErrors:true,fs});
        if(lead.kind!=='text'||lead.text.split(/\r?\n/)[0].trim()!==leadSession)return fail('待ち受け中に主担当が変わりました');
        heartbeat=await readHeartbeat(args.cosRoot,args.id,{throwIOErrors:true,fs});
        records=await readAskRecords(args.cosRoot,args.id,{throwIOErrors:true,fs});
        failures.records=0;
      }catch(error){
        const result=failed('records',error,'主担当・記録の読み取り');
        if(result)return result;
        await pause();continue;
      }
      if(args.signal?.aborted)return stopped();
      if(heartbeat&&heartbeat.owner!==owner&&(heartbeat.startedAt>startedAt||(heartbeat.startedAt===startedAt&&heartbeat.owner>owner))&&now-Date.parse(heartbeat.at)>=0&&now-Date.parse(heartbeat.at)<=6000)return {code:3,stdout:'',reason:'新しい待ち受けが起動しました'};
      if(now-lastWrite>=2000){
        try {
          await heartbeatWrite(fs,dir,{version:1,task:args.id,session:leadSession,owner,pid:process.pid,startedAt,at:new Date(now).toISOString()});
          lastWrite=now;failures.heartbeat=0;
        }catch(error){
          const result=failed('heartbeat',error,'heartbeat の書き込み');
          if(result)return result;
          await pause();continue;
        }
      }
      // 同期 fs の間は停止要求のハンドラーが動かないので、通知の前にイベントループへ戻す。
      // ps の完了から続く回は、1 回目の setImmediate がシグナルの受け取りより先に動くので 2 回戻す。
      await yieldToLoop();await yieldToLoop();
      if(args.signal?.aborted)return stopped();
      const answers=records.filter(r=>askState(r)==='answered'&&!r.ambiguous&&['board','cos'].includes(r.answer.by));
      if(answers.length)return {code:0,stdout:answers.map(r=>`answer\t${args.id}\t${r.number}\t${r.answer.answerId}\n${nextSteps(args.id,r.number,r.answer.answerId)}`).join('')};
      await pause();
    }
    return stopped();
  }catch(error){return fail('待ち受けを続けられません: '+error.message);}
  finally {
    try {await removeOwn();}
    catch(error){console.error('待ち受けの後始末に失敗しました: '+String(error.message).replace(/[\r\n]+/g,' '));}
  }
}
