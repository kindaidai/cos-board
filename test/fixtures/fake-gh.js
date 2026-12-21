#!/usr/bin/env node
import {appendFileSync} from 'node:fs';
let input='';
for await (const chunk of process.stdin)input+=chunk;
const body=JSON.parse(input);
if(process.env.FAKE_GH_CALLS)appendFileSync(process.env.FAKE_GH_CALLS,JSON.stringify({args:process.argv.slice(2),body,prompt:process.env.GH_PROMPT_DISABLED,update:process.env.GH_NO_UPDATE_NOTIFIER})+'\n');
const mode=process.env.FAKE_GH_MODE??'ok';
if(mode==='hang'){setInterval(()=>{},1000);}else if(mode==='auth'){console.error('gh auth login');process.exitCode=4;}else if(mode==='invalid'){console.log('invalid');}else if(mode==='fail'){console.error('private stderr');process.exitCode=1;}else{
 const data={rateLimit:{cost:1,remaining:5000,resetAt:'2026-12-01T01:00:00Z'}};
 const indexes=Object.keys(body.variables).filter(k=>k.startsWith('n')).map(k=>k.slice(1));
 for(const i of indexes)data['p'+i]=mode==='partial'&&i==='1'?null:body.query.includes('viewerDidAuthor')?{pullRequest:{state:'OPEN',viewerDidAuthor:true}}:{pullRequest:{state:'OPEN',isDraft:false,mergeable:'MERGEABLE',reviews:{pageInfo:{hasPreviousPage:false},nodes:[]},reviewRequests:{pageInfo:{hasNextPage:false},nodes:[]},reviewThreads:{totalCount:0,nodes:[]},commits:{nodes:[{commit:{statusCheckRollup:{state:'SUCCESS'}}}]}}};
 console.log(JSON.stringify({data,...(mode==='global-error'?{errors:[{type:'RATE_LIMITED'}]}:{})}));
 if(mode==='partial')process.exitCode=1;
}
