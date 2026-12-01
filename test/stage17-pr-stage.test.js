import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeVerdicts,settledUrls} from '../src/judge/pr-marks.js';
import {prStage} from '../src/judge/pr-stage.js';
import {prStageOf,validateBoard} from '../src/contract.js';
import {buildBoard} from '../src/judge/build-board.js';
import {url,status} from './pr-fixture.js';
const now=new Date('2026-12-01T00:10:00Z');
const ask=(extra={})=>({file:'1.md',number:1,protocol:2,form:'work',rewritten:false,stale:false,error:null,state:'waiting',since:'2026-12-01T00:00:00Z',answer:null,...extra});
const file=n=>({name:`${n}.md`,source:{kind:'text',text:`# ask/${n} [マージ] demo-backend#12\n- 種類: 作業\n\n## 作業\n${url}`}});
const verdict=a=>mergeVerdicts({asks:[a],files:[file(1)]})[0];
test('merge marks require all seven validity conditions',()=>{
 assert.equal(verdict(ask()).positive,true);
 for(const invalid of [{protocol:1},{form:'question'},{rewritten:true},{stale:true},{error:'error'},{state:'withdrawn'},{state:'legacy-answered'},{state:'error'},{state:'answered',answer:{at:now.toISOString(),choice:2}}])assert.equal(verdict(ask(invalid)).positive,false,JSON.stringify(invalid));
 for(const state of ['answered','acked','applied'])assert.equal(verdict(ask({state,answer:{at:now.toISOString(),choice:1}})).positive,true);
 const files=Array.from({length:31},(_,i)=>file(i+1));
 assert.equal(mergeVerdicts({asks:[ask({state:'answered',answer:{at:now.toISOString(),choice:1}})],files})[0].positive,false);
 assert.equal(mergeVerdicts({asks:[ask()],files})[0].positive,true);
});
test('latest verdict wins across tasks and negative wins ties',()=>{
 const a={url,at:'2026-12-01T00:00:00Z',positive:true}, b={url,at:'2026-12-01T00:01:00Z',positive:false}, c={url,at:'2026-12-01T00:02:00Z',positive:true};
 assert.deepEqual([...settledUrls([a,b])],[]);assert.deepEqual([...settledUrls([a,b,c])],[url]);
 assert.deepEqual([...settledUrls([c,{...c,positive:false}])],[]);assert.deepEqual([...settledUrls([{...c,positive:false},c])],[]);
});
test('stage and ordered blockers depend on GitHub and settle mark',()=>{
 assert.deepEqual(prStageOf(null,true),{stage:'unknown',blockers:[]});
 for(const [s,settled,want] of [[status(),true,'mergeable'],[status(),false,'settle'],[status({coderabbit:'none'}),false,'review'],[status({copilot:'requested'}),false,'review'],[status({copilot:'requested'}),true,'mergeable'],[status({coderabbit:'unknown'}),false,'settle'],[status({state:'merged'}),false,'merged'],[status({state:'closed'}),true,'closed']])assert.equal(prStageOf(s,settled).stage,want);
 assert.deepEqual(prStageOf(status({draft:true,conflict:'conflicting',ci:'failure',botThreads:2,threadsTruncated:true}),true),{stage:'blocked',blockers:['draft','conflict','ci-failure','bot-threads','threads-unknown']});
 assert.deepEqual(prStageOf(status({conflict:'unknown',ci:'pending'}),false).blockers,['conflict-unknown','ci-pending']);
});
test('read state handles disabled, loading, errors, stale and merged values',()=>{
 const base={url,enabled:true,settled:true,now};
 const entry={status:status(),checkedAt:'2026-12-01T00:09:00Z',error:null};
 for(const [extra,want] of [[{enabled:false,entry},'off'],[{},'loading'],[{problem:'タイムアウト'},'error'],[{entry},'ok'],[{entry:{...entry,error:'取得に失敗しました'}},'error'],[{entry:{...entry,checkedAt:'2026-12-01T00:00:00Z'}},'stale'],[{entry:{...entry,status:status({state:'merged'}),checkedAt:'2026-12-01T00:00:00Z'}},'ok']])assert.equal(prStage({...base,...extra}).read,want);
 const old=prStage({...base,entry,problem:'タイムアウト'});assert.equal(old.stage,'mergeable');assert.equal(old.readReason,'タイムアウト');
});
test('board emits stages and contract rejects inconsistent stage, blockers and URLs',()=>{
 const sources={ledger:{kind:'text',text:'| ID | 題 | 領域 | 種類 | 状態 | workspace | リポジトリ | PR | 次の動き | 更新 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'},workspaces:{ok:true,stdout:'[]'},agents:{ok:true,stdout:'[]'}};
 const board=buildBoard(sources,now);
 assert.deepEqual(board.prStages,[]);assert.deepEqual(validateBoard(board),[]);
 const stage=prStage({url,enabled:true,settled:true,now,entry:{status:status(),checkedAt:now.toISOString()}});
 assert.ok(validateBoard({...board,prStages:[stage]}).some(e=>e.includes('URL')));
 // Stage validation runs independently from the card URL set.
 for(const change of [{github:status({ci:'failure'})},{blockers:['draft']},{checkedAt:null},{read:'loading'},{read:'error',readReason:''},{github:status({botThreads:-1})}])assert.ok(validateBoard({...board,prStages:[{...stage,...change}]}).length>1,JSON.stringify(change));
});

test('board integrates published marks, ordered card URLs, cross-task invalidation and strict contract',()=>{
 const text=text=>({kind:'text',text});
 const ledger='## 進行中\n| ID | 状態 | 題 | PR |\n| --- | --- | --- | --- |\n| DEMO-1 | 作業中 | 一 | backend#99 |\n| DEMO-2 | 下書き | 二 | |';
 const contents=file(1).source.text;
 const published=(number,at,answer=null)=>({number,open:{at,form:'work',request:null,openId:'open-'+number,askSha256:'hash',deadline:null,options:[]},answer});
 const files=[{name:'1.md',source:text(contents),sha256:'hash'}];
 const sources={ledger:text(ledger),workspaces:{ok:true,stdout:'{"result":{"workspaces":[]}}'},agents:{ok:true,stdout:'{"result":{"agents":[]}}'},tasks:{
  'DEMO-1':{asks:{kind:'list',files},records:[published(1,'2026-12-01T00:00:00Z')]},
  'DEMO-2':{asks:{kind:'list',files},records:[published(1,'2026-12-01T00:01:00Z',{answerId:'a',by:'lead',at:'2026-12-01T00:02:00Z',choice:2,choiceText:'できない',note:'',withdrawn:false})]},
 }};
 const options={prRepos:{backend:'https://github.com/example/demo-backend/pull/'},prStatuses:{problem:null,entries:new Map([[url,{status:status(),checkedAt:now.toISOString()}]])}};
 let board=buildBoard(sources,now,options);
 assert.deepEqual(board.prStages.map(s=>s.url),[url,url.replace('12','99')]);
 assert.equal(board.prStages[0].settled,false);assert.equal(board.prStages[0].stage,'settle');assert.deepEqual(validateBoard(board),[]);
 sources.tasks['DEMO-2'].records=[];
 board=buildBoard(sources,now,options);
 assert.equal(board.prStages[0].settled,true);
 const card=board.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-1');assert.equal(card.prs[0].url,url);
 assert.equal(board.prStages[0].stage,'mergeable');
 for(const mutate of [b=>b.prStages.reverse(),b=>b.prStages.pop(),b=>b.prStages.push({...b.prStages[0]}),b=>b.prStages[0].stage='review']){const bad=structuredClone(board);mutate(bad);assert.ok(validateBoard(bad).length);}
 sources.tasks['DEMO-1'].asks.files[0].sha256='changed';board=buildBoard(sources,now,options);assert.equal(board.prStages[0].settled,false);
});
