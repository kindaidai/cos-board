import {prParts} from './pr.js';

function queryFields(urls) {
  const variables={}, declarations=[], fields=[];
  urls.forEach((url,i)=>{
    const parts=prParts(url);
    if(!parts)throw new TypeError('PR URL が不正');
    Object.assign(variables,{['o'+i]:parts.owner,['r'+i]:parts.repo,['n'+i]:parts.number});
    declarations.push(`$o${i}:String!,$r${i}:String!,$n${i}:Int!`);
    fields.push(`p${i}:repository(owner:$o${i},name:$r${i}){pullRequest(number:$n${i}){...f}}`);
  });
  return {variables,declarations,fields};
}

export function buildPrFactsQuery(urls) {
  const {variables,declarations,fields}=queryFields(urls);
  return {variables,query:`query(${declarations.join(',')}){rateLimit{cost remaining resetAt} ${fields.join(' ')}}
fragment f on PullRequest{state viewerDidAuthor}`};
}

export function buildPrQuery(urls) {
  const {variables,declarations,fields}=queryFields(urls);
  return {variables,query:`query(${declarations.join(',')}){rateLimit{cost remaining resetAt} ${fields.join(' ')}}
fragment f on PullRequest{
 state isDraft mergeable
 reviews(last:100){pageInfo{hasPreviousPage} nodes{state author{login __typename}}}
 reviewRequests(first:20){pageInfo{hasNextPage} nodes{requestedReviewer{__typename ... on Bot{login}}}}
 reviewThreads(first:100){totalCount nodes{isResolved comments(first:1){nodes{author{__typename}}}}}
 commits(last:1){nodes{commit{statusCheckRollup{state}}}}
}`};
}
const interpret='応答を解釈できません';
const enumValue=(value,map)=>{if(!Object.hasOwn(map,value))throw new Error(interpret);return map[value];};
function normalize(pr) {
  const state=enumValue(pr.state,{OPEN:'open',MERGED:'merged',CLOSED:'closed'});
  const conflict=enumValue(pr.mergeable,{MERGEABLE:'clean',CONFLICTING:'conflicting',UNKNOWN:'unknown'});
  if(typeof pr.isDraft!=='boolean')throw new Error(interpret);
  const reviews=pr.reviews.nodes, requests=pr.reviewRequests.nodes, threads=pr.reviewThreads.nodes;
  const previous=pr.reviews.pageInfo.hasPreviousPage,next=pr.reviewRequests.pageInfo.hasNextPage;
  if(typeof previous!=='boolean'||typeof next!=='boolean'||!Number.isSafeInteger(pr.reviewThreads.totalCount)||pr.reviewThreads.totalCount<threads.length)throw new Error(interpret);
  for(const review of reviews)enumValue(review.state,{PENDING:0,COMMENTED:0,APPROVED:0,CHANGES_REQUESTED:0,DISMISSED:0});
  const bot=(author,pattern)=>author?.__typename==='Bot'&&pattern.test(author.login);
  const reviewed=pattern=>reviews.some(r=>r.state!=='PENDING'&&bot(r.author,pattern));
  const copilot=requests.some(r=>bot(r.requestedReviewer,/^copilot/i))?'requested':reviewed(/^copilot/i)?'reviewed':previous||next?'unknown':'none';
  const coderabbit=reviewed(/^coderabbitai$/i)?'reviewed':previous?'unknown':'none';
  const rollup=pr.commits.nodes.at(-1)?.commit.statusCheckRollup;
  const ci=rollup==null?'none':enumValue(rollup.state,{SUCCESS:'success',FAILURE:'failure',ERROR:'failure',PENDING:'pending',EXPECTED:'pending'});
  let botThreads=0,humanThreads=0;
  for(const thread of threads){
    if(typeof thread.isResolved!=='boolean')throw new Error(interpret);
    if(!thread.isResolved){if(thread.comments.nodes[0]?.author?.__typename==='Bot')botThreads++;else humanThreads++;}
  }
  return {state,draft:pr.isDraft,coderabbit,copilot,ci,conflict,botThreads,humanThreads,threadsTruncated:pr.reviewThreads.totalCount>threads.length};
}
export function parsePrResponse(raw,urls) {
  return parseResponse(raw,urls,normalize);
}

export function parsePrFactsResponse(raw,urls) {
  const {results,problem}=parseResponse(raw,urls,pr=>{
    if(typeof pr.viewerDidAuthor!=='boolean'||typeof pr.state!=='string')throw new Error(interpret);
    return {state:enumValue(pr.state,{OPEN:'open',MERGED:'merged',CLOSED:'closed'}),mine:pr.viewerDidAuthor};
  });
  if(problem && ![...results.values()].some(result=>result.status))return null;
  return new Map(urls.map(url=>[url,results.get(url).status??null]));
}

function parseResponse({stdout='',stderr='',exitCode},urls,decode) {
  const results=new Map();let body,parsed=false;
  try{body=JSON.parse(stdout);parsed=true;}catch{}
  if(body?.data&&typeof body.data==='object'&&!Array.isArray(body.data)){
    const errors=Array.isArray(body.errors)?body.errors:[];
    urls.forEach((url,i)=>{
      const alias='p'+i, pr=body.data[alias]?.pullRequest;
      if(!pr||errors.some(e=>e.path?.[0]===alias)){results.set(url,{error:'PR が見つからないか、権限がありません'});return;}
      try{results.set(url,{status:decode(pr)});}catch{results.set(url,{error:interpret});}
    });
    const global=errors.filter(e=>!Array.isArray(e.path)||!e.path.length);
    const rate=body.data.rateLimit;
    return {results,rate:rate&&Number.isFinite(rate.cost)&&Number.isFinite(rate.remaining)&&Number.isFinite(Date.parse(rate.resetAt))?{cost:rate.cost,remaining:rate.remaining,resetAt:rate.resetAt}:null,
      problem:global.length?(global.some(e=>e.type==='RATE_LIMITED')?'利用枠の上限':'取得に失敗しました'):null};
  }
  const problem=exitCode===4||/gh auth login|HTTP 401/i.test(stderr)?'gh にログインしていません':/rate limit/i.test(stderr)?'利用枠の上限':!parsed||exitCode===0?interpret:'取得に失敗しました';
  return {results,rate:null,problem};
}
