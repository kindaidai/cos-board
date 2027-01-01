#!/usr/bin/env node
import {homedir} from 'node:os';
import {join} from 'node:path';
import {VALID_ID,VALID_ASK_NUMBER} from '../src/contract.js';
import * as ops from '../src/answer/operations.js';
import {readHeartbeat} from '../src/answer/store.js';
import {heartbeatAlive} from '../src/answer/state.js';
import {readSafe} from '../src/io/read-sources.js';
import {syncFs} from '../src/io/fs-backend.js';
import {waitForAnswers,nextSteps,receipt} from '../src/answer/wait.js';
const status={ok:0,already:3,invalid:2,forbidden:4,storage:5};
function parse(argv) {
  const options={},positional=[];
  const allowed=['cos-root','request','choice','note','interval-ms','owner-pid','all'];
  for(let i=0;i<argv.length;i++){
    const arg=argv[i];if(!arg.startsWith('--')){positional.push(arg);continue;}
    const inlineNote=arg.startsWith('--note=');
    const name=inlineNote?'note':arg.slice(2);if(!allowed.includes(name)||Object.hasOwn(options,name))throw new Error('不正な引数: '+arg);
    if(inlineNote)options.note=arg.slice('--note='.length);
    else if(name==='all')options[name]=true;
    else {if(argv[i+1]===undefined||(name!=='note'&&argv[i+1].startsWith('--')))throw new Error('値が必要です: '+arg);options[name]=argv[++i];}
  }
  const [command,id,ask,...rest]=positional;
  const perCommand={open:['request'],put:['choice','note'],ack:[],applied:[],wait:['interval-ms','owner-pid'],pending:['all'],withdraw:[],abandon:[],cleanup:[]};
  if(!Object.hasOwn(perCommand,command))throw new Error('使い方: cos-answer open|put|ack|applied|wait|pending|withdraw|abandon|cleanup');
  for(const name of Object.keys(options))if(name!=='cos-root'&&!perCommand[command].includes(name))throw new Error('このコマンドでは使えない引数: --'+name);
  if(command==='pending') {if(ask || (id&&options.all))throw new Error('pending は ID または --all を指定してください');}
  else if(!VALID_ID.test(id??''))throw new Error('タスク ID が不正です');
  if(id&&!VALID_ID.test(id))throw new Error('タスク ID が不正です');
  if(!['wait','pending','cleanup'].includes(command)){if(!VALID_ASK_NUMBER.test(ask??''))throw new Error('問いの番号は 1〜9999 です');}
  else if(ask)throw new Error('余分な引数があります');
  if(['withdraw','abandon'].includes(command)){if(!rest.length)throw new Error('理由が必要です');}
  else if(rest.length)throw new Error('余分な引数があります');
  for(const name of ['request','choice','interval-ms','owner-pid'])if(options[name]!==undefined){if(!/^\d+$/.test(options[name])||!Number.isSafeInteger(Number(options[name]))||(name!=='request'&&Number(options[name])<1))throw new Error('--'+name+' の数が不正です');options[name]=Number(options[name]);}
  return {command,id,ask:ask?Number(ask):undefined,reason:rest.join(' '),cosRoot:options['cos-root']??join(homedir(),'develop','.cos'),options};
}
async function main(){
  const {command,id,ask,reason,cosRoot,options}=parse(process.argv.slice(2));
  const actor=await ops.identifyActor(cosRoot,id,process.env.CLAUDE_CODE_SESSION_ID,command==='wait'?{fs:syncFs}:undefined);
  if(command!=='pending'&&!actor.role){console.error('呼び出し元に権限がありません');return 4;}
  const args={cosRoot,id,ask,actor,reason,request:options.request,choice:options.choice,note:options.note};
  if(command==='pending'){
    let records;
    try {records=await ops.pending(cosRoot,id);}
    catch(error){console.error(String(error.message).replace(/[\r\n]+/g,' '));return 5;}
    for(const r of records){
      if(r.state==='answered'){console.log(`ack\t${r.task}\t${r.number}\t${r.answer.answerId}\t${r.answer.by}\t${r.answer.at}`);process.stdout.write(nextSteps(r.task,r.number,r.answer.answerId));}
      else if(r.state==='acked'){console.log(`resume\t${r.task}\t${r.number}\t${r.answer.answerId}\t${r.ack.at}`);console.log(`# 次に: 適用済みか確認し、再適用を避けて再開する。受領の報告: ${receipt(r.number,r.answer.answerId)}。完了後に cos-answer applied ${r.task} ${r.number}、打ち切るなら cos-answer abandon ${r.task} ${r.number} <理由>`);}
      else if(r.state==='error')console.log(`error\t${r.task}\t${r.number}\t${r.error.replace(/[\r\n\t]/g,' ')}`);
      else console.log(`waiting\t${r.task}\t${r.number}\t${r.open.at}`);
    }
    return 0;
  }
  if(command==='wait'){
    const controller=new AbortController();const stop=()=>controller.abort();process.once('SIGTERM',stop);process.once('SIGINT',stop);
    try{const result=await waitForAnswers({...args,ownerPid:options['owner-pid'],intervalMs:options['interval-ms'],signal:controller.signal});if(result.stdout)process.stdout.write(result.stdout);if(result.reason)console.error(result.reason);return result.code;}
    finally{process.removeListener('SIGTERM',stop);process.removeListener('SIGINT',stop);}
  }
  const operation={open:ops.openAsk,put:ops.putAnswer,ack:ops.ackAnswer,applied:ops.markApplied,withdraw:ops.withdrawAsk,abandon:ops.abandonAnswer,cleanup:ops.cleanup}[command];
  const result=await operation(args),code=status[result.code];
  if(!['ok','already'].includes(result.code)){console.error(result.reason==='pane_only'?'pane_only: 本人が主担当の pane で直接答える問いです。CoS とボードからは記録できません':result.reason);return code;}
  for(const warning of result.warnings??[])console.error(warning);
  const created=result.code==='ok'?'created':'existing';
  if(command==='open')console.log(`open\t${id}\t${ask}\t${result.open.openId}`);
  if(['put','withdraw'].includes(command)){
    const a=result.answer;console.log(`answer\t${id}\t${ask}\t${a.answerId}\t${created}\t${a.by}\t${a.at}`);
  }
  if(['open','put','withdraw'].includes(command)){
    const source=await readSafe(cosRoot,['tasks',id],'lead');const lead=source.kind==='text'?source.text.split(/\r?\n/)[0].trim():null;
    console.log('waiter\t'+(heartbeatAlive(await readHeartbeat(cosRoot,id),lead,Date.now())?'alive':'none'));
  }
  if(command==='ack'){
    console.log(`ack\t${id}\t${ask}\t${result.answer.answerId}\t${created}`);console.log('answer\t'+JSON.stringify(result.answer));
    if(result.code==='already')console.log('applied\t'+(result.applied?'yes':'no'));
    if(result.answer.auto)console.log('# 自動で入った答え: 本人は押していない。確かめたのは PR のマージだけ');
    console.log('# 受領の報告: '+receipt(ask,result.answer.answerId));
  }
  if(['applied','abandon'].includes(command))console.log(`applied\t${id}\t${ask}\t${result.answer.answerId}\t${created}`);
  return code;
}
try{process.exitCode=await main();}catch(error){console.error(String(error.message).replace(/[\r\n]+/g,' '));process.exitCode=2;}
