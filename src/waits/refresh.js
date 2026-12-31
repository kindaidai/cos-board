import {WAITS} from '../contract.js';
import {createGh,createCompare,resolveGh} from '../io/gh-cli.js';
import {buildPrFactsQuery} from '../parse/pr-status.js';
import {prParts} from '../parse/pr.js';
import {resolver,reviewHints,prId} from './owner.js';
import {locked,load,json,save} from './store.js';

const fields=`number url title isDraft createdAt state viewerDidAuthor mergedAt closedAt mergeCommit{oid}
 reviewRequests(first:10){totalCount nodes{requestedReviewer{__typename}}}
 commits(last:1){nodes{commit{committedDate}}}
 comments(last:20){nodes{createdAt author{__typename login}}}
 reviews(last:30){nodes{submittedAt state author{__typename login}}}
 reviewThreads(last:20){nodes{comments(last:5){nodes{createdAt author{__typename login}}}}}
 timelineItems(last:20,itemTypes:[REVIEW_REQUESTED_EVENT,READY_FOR_REVIEW_EVENT]){
   nodes{__typename ...on ReviewRequestedEvent{createdAt requestedReviewer{__typename}} ...on ReadyForReviewEvent{createdAt}}
 }`;
function searchQuery(owners){
  return {query:`query($q:String!){viewer{login} search(query:$q,type:ISSUE,first:100){
    issueCount pageInfo{hasNextPage} nodes{...on PullRequest{${fields}}}} rateLimit{cost remaining}}`,
    variables:{q:'is:pr is:open author:@me archived:false '+owners.map(o=>'user:'+o).join(' ')}};
}
function batchQuery(urls){
  const body=buildPrFactsQuery(urls);
  body.query=body.query.replace('rateLimit{','viewer{login} rateLimit{').replace('{state viewerDidAuthor}','{'+fields+'}');
  return body;
}
async function query(gh,body){
  const result=await gh(body);
  if(result.kind!=='exited')throw Error('gh');
  const {data,errors}=JSON.parse(result.stdout);
  if(!data?.viewer?.login)throw Error('GitHub');
  return {data,errors:errors??[]};
}
const humanRequest=e=>['User','Team'].includes(e.requestedReviewer?.__typename);
const human=e=>e.author && e.author.__typename!=='Bot';
const nodes=c=>c?.nodes?.filter(Boolean)??[];
const ms=s=>Date.parse(s)||0;
function snapshot(p,self,okAt,previous){
  if(!prParts(p.url) || !p.state || !p.createdAt)throw Error('PR');
  const reviews=nodes(p.reviews).filter(human);
  const comments=[...nodes(p.comments),...nodes(p.reviewThreads).flatMap(t=>nodes(t.comments))];
  const activity=Math.max(ms(p.createdAt),...nodes(p.commits).map(c=>ms(c.commit.committedDate)),
    ...reviews.map(r=>ms(r.submittedAt)),...comments.filter(human).map(c=>ms(c.createdAt)),
    ...nodes(p.timelineItems).filter(e=>e.__typename==='ReadyForReviewEvent'||humanRequest(e)).map(e=>ms(e.createdAt)));
  const requests=nodes(p.reviewRequests);
  const oid=p.mergeCommit?.oid;
  const release=previous?.oid===oid?{released:previous?.released,compare:previous?.compare}:{};
  return {okAt,activity,oid,...release,title:p.title,mine:p.viewerDidAuthor,state:p.state,draft:p.isDraft,
    closed:ms(p.closedAt),merged:ms(p.mergedAt),
    requests:p.reviewRequests?.totalCount>requests.length?null:requests.filter(humanRequest).length,
    review:Math.max(0,...reviews.filter(r=>r.author.login!==self).map(r=>ms(r.submittedAt)))};
}
export function failed(old,error,now){
  return {...old,error,attempt:now,failedAt:old?.failedAt??now};
}

async function github({config,tasks,open,facts,now,available,gh,compare}){
  const owners=config.owners??[],old=facts.prs??{},prs={};
  const wanted=new Set(open.filter(w=>w.kind==='pr').map(w=>w.url));
  if(owners.length && available()){
    try{
      const {data,errors}=await query(gh,searchQuery(owners));
      const search=data.search;
      const found=search.nodes.filter(p=>prParts(p?.url));
      if(errors.length)throw Error('検索');
      if(search.issueCount>found.length || search.pageInfo?.hasNextPage)facts.error='PR 検索が途中で打ち切られました';
      for(const p of found)prs[p.url]=snapshot(p,data.viewer.login,now(),old[p.url]);
    }catch{
      facts.error='PR 検索を読めません';
      for(const url of Object.keys(old))prs[url]=failed(old[url],facts.error,now());
    }
  }
  const found=Object.keys(prs);
  const refs=resolver(config,[...found,...wanted],[...found,...Object.keys(old)]);
  for(const t of tasks)for(const h of reviewHints(t,refs))wanted.add(h.url);
  const urls=[...wanted].filter(u=>!prs[u] || prs[u].error);
  for(const u of urls)prs[u]=old[u];
  if(urls.length && available()){
    let result;
    try{result=await query(gh,batchQuery(urls));}catch{}
    urls.forEach((url,i)=>{
      const key='p'+i;
      try{
        const p=result.data[key].pullRequest;
        if(result.errors.some(e=>!e.path || e.path[0]===key))throw Error('PR');
        prs[url]=snapshot(p,result.data.viewer.login,now(),old[url]);
      }catch{prs[url]=failed(old[url],'PR を読めません',now());}
    });
  }
  facts.prs=prs;
  const targets=new Set(open.filter(w=>w.expect==='released').map(w=>w.url));
  const attempt=u=>prs[u]?.compare?.attempt??0;
  let calls=0;
  for(const url of [...targets].sort((a,b)=>attempt(a)-attempt(b))){
    const f=prs[url];
    if(!f || f.error || f.state!=='MERGED' || f.released)continue;
    if(!available() || calls>=5)break;
    const repo=prId(url).split('#')[0],branch=config.releaseBranches?.[repo];
    if(!branch || !f.oid){
      f.compare=failed(f.compare,'本番の枝またはコミットが不明',now());
      continue;
    }
    try{
      calls++;
      const {ahead_by}=await compare('repos/'+repo+'/compare/'+encodeURIComponent(branch)+'...'+f.oid);
      if(!Number.isInteger(ahead_by))throw Error('compare');
      f.compare={okAt:now(),attempt:now()};
      if(ahead_by===0)f.released=now();
    }catch{f.compare=failed(f.compare,'compare を読めません',now());}
  }
}

/** @returns {Promise<import('../contract.js').WaitFacts>} */
export async function refresh({config,tasks,log,facts:old={},limits=WAITS},deps={}){
  const now=deps.now??Date.now,started=now();
  const facts={...old,started,error:null};
  const available=()=>now()-started<limits.refreshBudgetMs;
  const open=[...log.waits.values()].filter(w=>!w.closed);
  const path=resolveGh();
  const gh=deps.gh??createGh({path}),compare=deps.compare??createCompare({path});
  await github({config,tasks,open,facts,now,available,gh,compare});
  if(config.slack?.enabled && config.slack.keychainService){
    const {readThreads}=await import('../io/slack-replies.js');
    await readThreads({open,tasks,facts,slack:config.slack,limits,now,available,failed},deps);
  }
  return facts;
}

export async function runRefresh(root,state,ifStale,deps){
  const now=(deps.now??Date.now)();
  await locked(state,'refresh',300000,now,async()=>{
    const data=await load(root);
    const facts=await json(state,'facts');
    if(ifStale && now-facts.started<data.limits.refreshMs)return;
    if(data.log.errors.length)throw Error('waits-log L'+data.log.errors[0]);
    await save(state,'facts',await refresh({...data,facts},deps));
  });
  return {code:0,stdout:''};
}
