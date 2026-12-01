import {open,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createHerdr} from '../io/herdr-cli.js';
import {stateDirectory} from '../io/token.js';
import {createSlackSeen} from '../io/slack-seen.js';
import {readSources} from '../io/read-sources.js';
import {buildBoard} from '../judge/build-board.js';
import {eventDirectory,createEventStore} from '../watch/store.js';
import {readCheckExtras} from './read-extras.js';
import {checkError,cleanCheck} from './checks.js';

/** @returns {Promise<{code:number,stdout:string,stderr:string}>} */
export async function runCheck(options,{read=readSources,readExtras=readCheckExtras,build=buildBoard,now=Date.now,sleep=delay}={}) {
 let rows=[],stderr='';
 try {
  const stateDir=options.stateDir??stateDirectory(),herdr=options.herdr??createHerdr({path:options.herdrPath}),args={...options,stateDir};
  // 一覧だけ本物を使う。blocked の pane であっても画面は読まない。
  const readOptions={...args,herdr:{list:(...values)=>herdr.list(...values),read:async()=>({ok:false,reason:'検査では画面を読みません'})}};
  let seenProblem=null;
  const seen=await createSlackSeen({directory:stateDir,log:message=>{seenProblem=message;}});
  if(!seen)seenProblem='Slack の「見た」の記録を読めません';
  async function inspect(){
   const [sources,extras]=await Promise.all([read(readOptions),readExtras(args)]);
   return build(sources,new Date(now()),{slackSeen:seen?.entries()??null,check:{extras}}).checks;
 }
  rows=await inspect();
  if(rows.some(row=>row.kind==='unreadable')){await sleep(1000);rows=await inspect();}
  if(seenProblem)rows.unshift(checkError(seenProblem));
  // 状態先の安全性と権限は見張りと同じ契約で検査する。控えや印は書き換えない。
  await createEventStore(stateDir,{cosRoot:options.cosRoot});
  const root=await eventDirectory(stateDir,options.cosRoot),temp=join(root,`.check-last-${randomUUID()}`);
  try{
   const file=await open(temp,'wx',0o600);
   try{await file.writeFile(JSON.stringify({version:1,at:new Date(now()).toISOString(),lines:rows.length})+'\n');await file.sync();}finally{await file.close();}
   await rename(temp,join(root,'check-last.json'));
  }finally{await unlink(temp).catch(()=>{});}
 }catch(error){rows.unshift(checkError('検査を実行できません: '+String(error.message)));stderr=cleanCheck(error.message);}
 return {code:rows.some(row=>row.kind==='check-error')?2:rows.length?1:0,stdout:rows.map(row=>[row.kind,row.id,row.message].map(cleanCheck).join('\t')+'\n').join(''),stderr};
}
