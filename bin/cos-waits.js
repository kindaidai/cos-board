#!/usr/bin/env node
import {randomBytes} from 'node:crypto';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {stateDirectory} from '../src/io/token.js';
import {cleanCheck} from '../src/check/checks.js';
import {iso,makeAdd,targetFields} from '../src/waits/log.js';
import {load,json,save,append} from '../src/waits/store.js';
import {judge} from '../src/waits/judge.js';
import {select,sorted} from '../src/waits/budget.js';

import {VALID_ID} from '../src/contract.js';
import {sealTask,unregistered} from '../src/waits/store.js';
import {sealEvents} from '../src/waits/owner.js';

const commands={
  none:[1,'note'],seal:[1,''],
  refresh:[0,'if-stale'],
  add:[0,'kind what then impact task ref label origin src look'],
  close:[1,'reason note'],assign:[2,''],snooze:[1,'until note'],
  list:[0,'task all'],due:[0,''],check:[0,''],
};
function parse(args){
  const positional=[],fields=Object.create(null);
  for(let i=0;i<args.length;i++){
    const arg=args[i];
    if(!arg.startsWith('--')){positional.push(arg);continue;}
    const key=arg.slice(2);
    const value=['all','if-stale'].includes(key)?true:args[++i];
    if(!key || !value || String(value).startsWith('--') || key in fields)throw Error('引数が不正です');
    fields[key]=value;
  }
  const [op,...rest]=positional;
  if(!Object.hasOwn(commands,op) || commands[op][0]!==rest.length)throw Error('コマンドが不正です');
  const root=resolve(fields['cos-root']??resolve(homedir(),'develop','.cos'));
  const state=resolve(fields['state-dir']??stateDirectory());
  delete fields['cos-root'];
  delete fields['state-dir'];
  const allowed=commands[op][1]+' '+(op==='add'?targetFields[fields.kind]??'':'');
  for(const k of Object.keys(fields)){
    if(!allowed.split(' ').includes(k))throw Error('オプションが不正です');
    if(['look','due','since','until'].includes(k))fields[k]=iso(fields[k]);
  }
  if(fields.from)fields.from=fields.from.split(',');
  return {root,state,op,fields,rest};
}

const newId=()=>'w-'+randomBytes(4).toString('hex');
const format=rows=>rows.map(r=>r.kind+'\t'+r.id+'\t'+cleanCheck(r.message).replace(/(https?:\/\/[^\s］]+) */g,'$1 ')+'\n').join('');
export async function run(args,deps={}){
  const now=(deps.now??Date.now)();
  try{
    const {op,fields,root,state,rest:[id,task]}=parse(args);
    if(op==='none' || op==='seal'){
      if(!VALID_ID.test(id))throw Error('担当 ID が不正です');
      const at=new Date(now).toISOString();
      return await append(root,now,async data=>{
        if(op==='none')return [{v:1,op,at,task:id,...fields}];
        const task=await sealTask(root,id,data.tasks);
        const facts=await json(state,'facts');
        return sealEvents(data,task,at,newId,Object.keys(facts.prs??{}));
      });
    }
    if(op==='refresh'){
      const {runRefresh}=await import('../src/waits/refresh.js');
      return await runRefresh(root,state,fields['if-stale'],deps);
    }
    if(['add','close','assign','snooze'].includes(op)){
      const at=new Date(now).toISOString();
      return await append(root,now,async({tasks,limits})=>{
        if(op==='add')return [makeAdd(fields,newId(),at,limits)];
        if(op==='assign' && !tasks.some(t=>t.id===task))throw Error('進行中の担当がありません');
        return [{v:1,op,at,id,task,...fields}];
      });
    }
    const data=await load(root);
    const facts=await json(state,'facts');
    const {rows,list}=judge({...data,now,facts});
    if(op==='list')return {code:0,stdout:format(list.filter(w=>(fields.all || !w.closed) && (!fields.task || w.task===fields.task)))};
    rows.push(...await unregistered(root,data));
    const errors=data.log.errors;
    const result=op==='due' && !errors.length?{rows:sorted(rows)}:
      select(rows,{now,errors,limits:data.limits,local:deps.local,shown:await json(state,'shown')});
    const ids=data.unreadableTasks;
    if(ids.length)result.rows.push({kind:'check-error',id:'waits-task',
      message:'読めない担当 '+ids.length+' 件: '+ids.slice(0,5).join(' ')});
    if(op==='check')await save(state,'shown',result.shown);
    return {code:0,stdout:format(result.rows)};
  }catch(error){
    return {code:2,stdout:'',stderr:cleanCheck(error.message)};
  }
}
if(process.argv[1]===import.meta.filename){
  const result=await run(process.argv.slice(2));
  if(result.stdout)process.stdout.write(result.stdout);
  if(result.stderr)console.error(result.stderr);
  process.exitCode=result.code;
}
