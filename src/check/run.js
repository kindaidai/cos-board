import {open,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {readTicketConfig} from '../io/ticket-config.js';
import {createGh,resolveGh} from '../io/gh-cli.js';
import {CHECK} from '../contract.js';
import {readPrCache,createPrFacts} from './pr-facts.js';
import {createHerdr} from '../io/herdr-cli.js';
import {stateDirectory} from '../io/token.js';
import {createSlackSeen} from '../io/slack-seen.js';
import {readSources} from '../io/read-sources.js';
import {buildBoard} from '../judge/build-board.js';
import {eventDirectory,createEventStore} from '../watch/store.js';
import {readCheckExtras} from './read-extras.js';
import {checkError,cleanCheck} from './checks.js';

async function writeJson(root,name,value){
 const temp=join(root,`.${name}-${randomUUID()}`);
 try{
  const file=await open(temp,'wx',0o600);
  try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync();}finally{await file.close();}
  await rename(temp,join(root,name+'.json'));
 }finally{await unlink(temp).catch(()=>{});}
}

/** @returns {Promise<{code:number,stdout:string,stderr:string}>} */
export async function runCheck(options,{
 read=readSources,readExtras=readCheckExtras,build=buildBoard,now=Date.now,sleep=delay,
 gh,readConfig=readTicketConfig,readCache=readPrCache,writeCache=writeJson,
}={}) {
 let rows=[],stderr='';
 try {
  const stateDir=options.stateDir??stateDirectory(),herdr=options.herdr??createHerdr({path:options.herdrPath}),args={...options,stateDir};
  // 一覧だけ本物を使う。blocked の pane であっても画面は読まない。
  const readOptions={...args,herdr:{list:(...values)=>herdr.list(...values),read:async()=>({ok:false,reason:'検査では画面を読みません'})}};
  let seenProblem=null;
  const seen=await createSlackSeen({directory:stateDir,log:message=>{seenProblem=message;}});
  if(!seen)seenProblem='Slack の「見た」の記録を読めません';
  let prRepos={},cache,urls=[];
  try{prRepos=(await readConfig()).prRepos??{};}catch{}
  async function inspect(){
   // archive への移動中に両方で根拠を見落とさないよう、現役を先に読む。
   const sources=await read(readOptions),extras=await readExtras({...args,slackFeed:sources?.slackFeed});
   const time=new Date(now()),slackSeen=seen?.entries()??null;
   const assemble=(prFacts,onWaitIdleUrls)=>build(sources,time,{prRepos,slackSeen,check:{extras,prFacts,onWaitIdleUrls}});
   urls=[];
   const board=assemble(new Map(),values=>{urls=values;});
   if(!urls.length)return board.checks;
   if(!cache){
    const path=resolveGh({option:options.ghPath});
    const query=path?(gh??createGh({path,timeoutMs:CHECK.prFactsTimeoutMs})):null;
    cache=createPrFacts(await readCache(await eventDirectory(stateDir,options.cosRoot)),query);
   }
   return assemble(await cache.read(urls,time)).checks;
  }
  rows=await inspect();
  if(rows.some(row=>row.kind==='unreadable')){await sleep(1000);rows=await inspect();}
  if(seenProblem)rows.unshift(checkError(seenProblem));
  // 状態先の安全性と権限は見張りと同じ契約で検査する。控えや印は書き換えない。
  await createEventStore(stateDir,{cosRoot:options.cosRoot});
  const root=await eventDirectory(stateDir,options.cosRoot);
  if(cache && urls.length){
   try{await writeCache(root,'check-pr',cache.snapshot(now()));}
   catch{} // 控えが書けなくても検査は有効。次回取り直す。
  }
  await writeJson(root,'check-last',{version:1,at:new Date(now()).toISOString(),lines:rows.length});
 }catch(error){rows.unshift(checkError('検査を実行できません: '+String(error.message)));stderr=cleanCheck(error.message);}
 return {code:rows.some(row=>row.kind==='check-error')?2:rows.length?1:0,stdout:rows.map(row=>[row.kind,row.id,row.message].map(cleanCheck).join('\t')+'\n').join(''),stderr};
}
