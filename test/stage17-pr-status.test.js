import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildPrQuery,parsePrResponse} from '../src/parse/pr-status.js';
import {url,node,response} from './pr-fixture.js';
test('query uses validated variables and bounded connections',()=>{
 const q=buildPrQuery([url]); assert.deepEqual(q.variables,{o0:'example',r0:'demo-backend',n0:12});
 assert.ok(!q.query.includes('example')); assert.match(q.query,/reviews\(last:100\)/); assert.throws(()=>buildPrQuery([url+'?bad']));
});
test('normalization prioritizes requested bots, counts unresolved threads and CI',()=>{
 const n=node({reviews:{pageInfo:{hasPreviousPage:false},nodes:[{state:'COMMENTED',author:{login:'CoPilot-review',__typename:'Bot'}},{state:'PENDING',author:{login:'coderabbitai',__typename:'Bot'}}]},reviewRequests:{pageInfo:{hasNextPage:false},nodes:[{requestedReviewer:{__typename:'Bot',login:'copilot-review'}}]},reviewThreads:{totalCount:4,nodes:[{isResolved:false,comments:{nodes:[{author:{__typename:'Bot'}}]}},{isResolved:false,comments:{nodes:[{author:{__typename:'User'}}]}},{isResolved:true,comments:{nodes:[]}}]},mergeable:'CONFLICTING',commits:{nodes:[{commit:{statusCheckRollup:{state:'ERROR'}}}]}});
 const s=parsePrResponse(response([n]),[url]).results.get(url).status;
 assert.deepEqual(s,{state:'open',draft:false,coderabbit:'none',copilot:'requested',ci:'failure',conflict:'conflicting',botThreads:1,humanThreads:1,threadsTruncated:true});
});
test('truncated reviews are unknown and absent CI does not block',()=>{
 const n=node({reviews:{pageInfo:{hasPreviousPage:true},nodes:[]},reviewRequests:{pageInfo:{hasNextPage:true},nodes:[]},commits:{nodes:[{commit:{statusCheckRollup:null}}]}});
 const s=parsePrResponse(response([n]),[url]).results.get(url).status;
 assert.equal(s.coderabbit,'unknown');assert.equal(s.copilot,'unknown');assert.equal(s.ci,'none');
});
test('partial and global errors preserve readable PRs even on exit 1',()=>{
 const other=url.replace('12','13');
 let r=parsePrResponse({...response([node(),null],{errors:[{path:['p1'],type:'NOT_FOUND'}]}),exitCode:1},[url,other]);
 assert.ok(r.results.get(url).status);assert.equal(r.results.get(other).error,'PR が見つからないか、権限がありません');assert.equal(r.problem,null);
 r=parsePrResponse(response([node()],{errors:[{type:'RATE_LIMITED'}]}),[url]);assert.ok(r.results.get(url).status);assert.equal(r.problem,'利用枠の上限');
 assert.equal(parsePrResponse(response([node()],{errors:[{message:'secret'}]}),[url]).problem,'取得に失敗しました');
});
test('errors have safe reasons and unknown enum values fail only their PR',()=>{
 for(const [input,want] of [[{exitCode:4,stderr:'secret',stdout:''},'gh にログインしていません'],[{exitCode:1,stderr:'HTTP 401',stdout:'{}'},'gh にログインしていません'],[{exitCode:1,stderr:'rate limit',stdout:'{}'},'利用枠の上限'],[{exitCode:1,stderr:'secret',stdout:'{}'},'取得に失敗しました'],[{exitCode:0,stdout:'{}'},'応答を解釈できません'],[{exitCode:1,stdout:'invalid'},'応答を解釈できません']])assert.equal(parsePrResponse(input,[url]).problem,want);
 for(const field of [{state:'NEW'},{mergeable:'NEW'},{commits:{nodes:[{commit:{statusCheckRollup:{state:'NEW'}}}]}}])assert.equal(parsePrResponse(response([node(field)]),[url]).results.get(url).error,'応答を解釈できません');
});

test('all CI states and Bot identities normalize conservatively',()=>{
 for(const [state,want] of [['SUCCESS','success'],['FAILURE','failure'],['ERROR','failure'],['PENDING','pending'],['EXPECTED','pending']])assert.equal(parsePrResponse(response([node({commits:{nodes:[{commit:{statusCheckRollup:{state}}}]}})]),[url]).results.get(url).status.ci,want);
 const reviews={pageInfo:{hasPreviousPage:false},nodes:[{state:'COMMENTED',author:{__typename:'Bot',login:'copilot-pull-request-reviewer'}},{state:'APPROVED',author:{__typename:'Bot',login:'coderabbitai'}}]};
 let result=parsePrResponse(response([node({reviews})]),[url]).results.get(url).status;assert.equal(result.copilot,'reviewed');assert.equal(result.coderabbit,'reviewed');
 for(const r of reviews.nodes)r.author.__typename='User';
 result=parsePrResponse(response([node({reviews})]),[url]).results.get(url).status;assert.equal(result.copilot,'none');assert.equal(result.coderabbit,'none');
});

test('valid JSON without data and nonzero exit is retrieval failure, not invalid JSON',()=>{
 assert.equal(parsePrResponse({stdout:'null',exitCode:1,stderr:''},[url]).problem,'取得に失敗しました');
});

test('Bot review login matching is case-insensitive',()=>{
 const reviews={pageInfo:{hasPreviousPage:false},nodes:[{state:'COMMENTED',author:{__typename:'Bot',login:'CodeRabbitAI'}}]};
 assert.equal(parsePrResponse(response([node({reviews})]),[url]).results.get(url).status.coderabbit,'reviewed');
});
