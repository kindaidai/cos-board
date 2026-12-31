import test from 'node:test';
import assert from 'node:assert/strict';

import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {run} from '../bin/cos-waits.js';

const header='## 進行中\n| ID | 状態 | PR |\n| --- | --- | --- |\n';
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'waits-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=name=>join(dir,name);
 const write=(name,data)=>writeFileSync(path(name),data);
 mkdirSync(path('waits'));
 write('ledger.md',header+'| task-a | 作業中 | app#12 |\n');
 let time=Date.parse('2026-01-04T12:00:00Z');
 const call=(args,deps={})=>run([...args,'--cos-root',dir,'--state-dir',path('state')],{now:()=>time,...deps});
 return {path,write,call,tick:ms=>time+=ms};
}

import {refresh} from '../src/waits/refresh.js';
import {foldLog,makeAdd} from '../src/waits/log.js';
import {judge} from '../src/waits/judge.js';

const now=Date.parse('2026-01-04T12:00Z'),at='2026-01-01T12:00:00Z';
const url='https://github.com/acme/app/pull/12';
const config={owners:['acme'],releaseBranches:{'acme/app':'main'}};
const author={__typename:'User',login:'self'};
const recent=new Date(now).toISOString();
const node={url,createdAt:at,state:'OPEN',viewerDidAuthor:true,isDraft:false,title:'test',
 reviewRequests:{nodes:[{requestedReviewer:{__typename:'Bot'}}]},
 timelineItems:{nodes:[{__typename:'ReviewRequestedEvent',requestedReviewer:{__typename:'Bot'},createdAt:recent}]},
 reviews:{nodes:[{author,submittedAt:at}]},comments:{nodes:[{author:{__typename:'Bot'},createdAt:recent}]}};
const response=data=>({kind:'exited',exitCode:0,stdout:JSON.stringify({data:{viewer:{login:'self'},...data}})});
const input={tasks:[],config,log:foldLog('')};
const search=pr=>response({search:{nodes:[pr],issueCount:2}});
test('本文の名前は前回の控えから解決し、未取得の待ちだけからは推測しない',async()=>{
 const pending=url.replace('/app/','/tools/');
 const log=foldLog(JSON.stringify(makeAdd({kind:'pr',expect:'review',url:pending,what:'確認',then:'連絡'},'w-00000001',at)));
 const tasks=[{id:'task-a',prs:[],reports:[{request:1,state:'need-external',at,text:'app#13、tools#14 のレビュー待ち'}]}];
 const facts=await refresh({tasks,log,config:{},facts:{prs:{[url]:{okAt:now}}}},
  {now:()=>now,gh:async()=>response({})});
 assert.deepEqual(Object.keys(facts.prs),[pending,url.replace('12','13')]);
});
test('検索の打ち切り、bot を除いた 72 時間、人のコメントとチーム依頼',async()=>{
 const bodies=[];
 const read=pr=>refresh(input,{now:()=>now,gh:async body=>{bodies.push(body);return search(pr);}});
 const facts=await read(node);
 assert.match(bodies[0].query,/^query/);
 assert.match(JSON.stringify(bodies[0]),/user:acme/);
 assert.equal(facts.prs[url].requests,0);
 assert.deepEqual(judge({...input,facts,now}).rows.map(r=>r.kind),['pr-idle','check-error']);
 const next=await read({...node,comments:{nodes:[{author,createdAt:recent}]},
   reviewRequests:{nodes:[{requestedReviewer:{__typename:'Team'}}]},reviews:{nodes:[{author,submittedAt:recent}]}});
 assert.equal(next.prs[url].requests,1);
 assert.equal(next.prs[url].review,0);
 assert.equal(judge({...input,facts:next,now}).rows.length,1);
});
test('一括取得、compare は 5 本まで、反映済みは再確認しない',async()=>{
 const urls=Array.from({length:6},(_,i)=>url+i);
 const log=foldLog(urls.map((url,i)=>JSON.stringify(makeAdd({kind:'pr',expect:'released',url,what:'a',then:'b'},'w-0000000'+i,at))).join('\n'));
 const calls=[],queries=[];
 const gh=async body=>{
  queries.push(body);
  return response(Object.fromEntries(urls.map((url,i)=>['p'+i,{pullRequest:{...node,url,state:'MERGED',mergedAt:at,mergeCommit:{oid:'abc123'}}}])));
 };
 const deps={gh,now:()=>now,compare:async path=>{calls.push(path);return {ahead_by:0};}};
 const args={...input,config:{...config,owners:[]},log};
 const facts=await refresh(args,deps);
 assert.equal(queries.length,1);
 assert.match(queries[0].query,/p5:repository/);
 assert.equal(calls.length,5);
 assert.equal(calls[0],'repos/acme/app/compare/main...abc123');
 const next=await refresh({...args,facts},deps);
 assert.equal(calls.length,6);
 assert.ok(urls.every(u=>next.prs[u].released));
});
test('死んだ lock を奪い、10 分以内と生きた lock は読み飛ばす',async t=>{
 const {path,write,call,tick}=setup(t);
 write('waits/log.jsonl','');
 write('waits/config.json',JSON.stringify(config));
 mkdirSync(path('state/waits'),{recursive:true});
 const lock='state/waits/refresh.lock';
 write(lock,JSON.stringify({pid:2147483647,started:now}));
 let n=0;
 const run=()=>call(['refresh','--if-stale'],{gh:async()=>{n++;return search(node);}});
 assert.equal((await run()).code,0);
 await run();
 assert.equal(n,1);
 write(lock,JSON.stringify({pid:process.pid,started:tick(600001)}));
 await run();
 assert.equal(n,1);
});
test('持ち時間後は追加取得を始めない',async()=>{
 const log=foldLog(JSON.stringify(makeAdd({kind:'pr',url:url+'1',expect:'merged',what:'a',then:'b'},'w-00000001',at)));
 let clock=now,n=0;
 await refresh({...input,log},{now:()=>clock,gh:async()=>{clock+=60000;n++;return search(node);}});
 assert.equal(n,1);
});

const slack={enabled:true,keychainService:'test',selfUserId:'U1'};
function threads(n,limits={}){
 const events=Array.from({length:n},(_,i)=>makeAdd({kind:'slack-reply',what:'a',then:'b',
   url:'https://example.slack.com/archives/C'+i+'/p1700000000000100'},'w-'+String(i).padStart(8,'0'),at));
 return {...input,config:{slack},log:foldLog(events.map(e=>JSON.stringify(e)).join('\n')),
   limits:{refreshBudgetMs:60000,slackCallsPerRun:20,...limits}};
}
const deps={now:()=>now,key:async()=> 'secret',sleep:async()=>{}};
const page=(more=false)=>Response.json({ok:true,messages:[
 {user:'U2',ts:'1700000010.000000',text:'private'},{bot_id:'B1',user:'U3',ts:'1700000011.000000'}],
 response_metadata:{next_cursor:more?'next':''},has_more:more});
test('Slack は古い順、ページ込み上限、本文と鍵を排除し 1.2 秒あける',async()=>{
 const args=threads(3,{slackCallsPerRun:2});
 const requests=[],delays=[];
 const fetch=async(url,options)=>{requests.push([new URL(url),options]);return page();};
 const a=await refresh(args,{...deps,fetch,sleep:async ms=>delays.push(ms)});
 assert.deepEqual(delays,[1200]);
 assert.equal(requests.length,2);
 assert.deepEqual(a.threads['C0:1700000000.000100'].messages,[{user:'U2',ts:'1700000010.000000'}]);
 assert.doesNotMatch(JSON.stringify(a),/private|secret/);
 await refresh({...args,facts:a},{...deps,fetch});
 assert.equal(requests[2][0].searchParams.get('channel'),'C2');
 for(const [url,options] of requests){
  assert.equal(url.origin+url.pathname,'https://slack.com/api/conversations.replies');
  assert.equal(options.method,'GET');
 }
});
test('2 ページで読み切れない場合は不明、429 の Retry-After 中は読み飛ばす',async()=>{
 const args=threads(4);
 let n=0;
 const fetch=async()=>++n<=2?page(true):new Response('',{status:429,headers:{'Retry-After':'900'}});
 const facts=await refresh(args,{...deps,fetch});
 assert.match(facts.threads['C0:1700000000.000100'].error,/返信が多い/);
 await refresh({...args,facts},{...deps,fetch});
 assert.equal(n,3);
});
test('Slack だけの失敗で前回の結果と失敗開始時刻を残す',async()=>{
 const args=threads(1);
 args.config={...config,slack};
 const gh=async()=>search(node);
 const a=await refresh(args,{...deps,gh,fetch:async()=>page()});
 const b=await refresh({...args,facts:a},{...deps,gh,key:async()=>{throw Error('secret');}});
 assert.ok(b.prs[url].okAt);
 const f=b.threads['C0:1700000000.000100'];
 assert.equal(f.messages.length,1);
 assert.ok(f.error);
 assert.equal(f.failedAt,now);
 assert.doesNotMatch(JSON.stringify(b),/secret/);
});

test('同じスレッドを最古の since から一度だけ読み、眠る待ちは除外',async()=>{
 const url='https://example.slack.com/archives/C1/p1700000000000100';
 const events=[0,1,2].map(i=>makeAdd({kind:'slack-reply',url,what:'a',then:'b',task:i===2?'task-a':null,
   since:'2026-01-0'+(3-i)+'T00:00:00Z'},'w-0000000'+i,at));
 const log=foldLog(events.map(e=>JSON.stringify(e)).join('\n'));
 const seen=[];
 await refresh({...input,tasks:[{id:'task-a',reports:[]}],log,config:{slack}},
   {...deps,fetch:async u=>{seen.push(u.searchParams.get('oldest'));return page();}});
 assert.deepEqual(seen,['1767312000.000000']);
});
test('PR の一部だけが失敗したら、その PR の前回の結果に理由を付ける',async()=>{
 const urls=[url,url+'1'];
 const log=foldLog(urls.map((url,i)=>JSON.stringify(makeAdd({kind:'pr',url,what:'a',then:'b',expect:'merged'},'w-0000000'+i,at))).join('\n'));
 const gh=async()=>response({p0:{pullRequest:node},p1:null});
 const facts=await refresh({...input,log,config:{},facts:{prs:{[urls[1]]:{okAt:now-1,state:'OPEN'}}}},{now:()=>now,gh});
 assert.equal(facts.prs[url].okAt,now);
 assert.equal(facts.prs[urls[1]].okAt,now-1);
 assert.ok(facts.prs[urls[1]].error);
});
