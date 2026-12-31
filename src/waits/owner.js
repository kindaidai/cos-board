import {makeAdd} from './log.js';
import {prParts,prUrlsIn} from '../parse/pr.js';

export function prId(url){
  const {owner,repo,number}=prParts(url);
  return owner+'/'+repo+'#'+number;
}

// 同名が複数あるときは担当を推測しない。
export function resolver(config,urls,reportUrls=urls){
  const aliases=config.repoAliases??{};
  const known=links=>new Set([...Object.values(aliases),...Object.keys(config.releaseBranches??{}),
    ...links.map(url=>prId(url).split('#')[0])]);
  const taskRepos=known(urls);
  const reportRepos=reportUrls===urls?taskRepos:known(reportUrls);
  function resolve(name,{fromReport=false}={}){
    const repos=fromReport?reportRepos:taskRepos;
    if(fromReport && name.includes('/')){
      return repos.has(name) || config.owners?.includes(name.split('/')[0])?name:null;
    }
    if(Object.hasOwn(aliases,name))return aliases[name];
    if(name.includes('/'))return name;
    for(const suffix of ['/'+name,'-'+name]){
      const matches=[...repos].filter(repo=>repo.endsWith(suffix));
      if(matches.length)return matches.length===1?matches[0]:null;
    }
    if(!fromReport && config.owners?.length===1)return config.owners[0]+'/'+name;
  }
  function links(task,options){
    return task.prs.flatMap(ref=>{
      if(prParts(ref))return [ref];
      const [name,n]=ref.split('#');
      const repo=resolve(name,options);
      const url='https://github.com/'+repo+'/pull/'+n;
      return repo && prParts(url)?[url]:[];
    });
  }
  return {resolve,links};
}

function reviewUrls(text,task,refs){
  const urls=prUrlsIn(text);
  if(urls.length)return urls;
  const numbers=new Set([...text.matchAll(/#(\d+)/g)].map(m=>m[1]));
  if(!numbers.size)return refs.links(task);
  const short=[...text.matchAll(/(?<![\w./-])([A-Za-z0-9][\w.-]*(?:\/[\w.-]+)?)\s*#(\d+)/g)];
  const resolved=refs.links({prs:short.map(([,name,n])=>name+'#'+n)},{fromReport:true});
  if(resolved.length)return resolved;
  return refs.links(task).filter(url=>numbers.has(String(prParts(url).number)));
}

function reviewRequests(task,refs){
  const last=new Map();
  for(const r of task.reports)if(r.state!=='note')last.set(r.request,r);
  const hints=[];
  let unresolvedAt=null;
  for(const r of last.values()){
    if(r.state!=='need-external' || !/レビュー|review|approve|承認/i.test(r.text))continue;
    const urls=reviewUrls(r.text,task,refs);
    if(!urls.length && /#\d/.test(r.text))unresolvedAt=Math.max(unresolvedAt??-Infinity,Date.parse(r.at));
    for(const url of urls)hints.push({url,since:r.at,task:task.id});
  }
  return {hints,unresolvedAt};
}

export function reviewHints(task,refs){
  return reviewRequests(task,refs).hints;
}

export function ownership(url,tasks,refs,assigned){
  const repo=prId(url).split('#')[0],candidates=[];
  const number=new RegExp('(?:#|/pull/)'+prParts(url).number+'(?!\\d)');
  for(const t of tasks){
    if(t.id===assigned || refs.links(t).includes(url) ||
       (t.repos.some(name=>refs.resolve(name)===repo) &&
        t.reports.some(r=>r.state!=='note' && prUrlsIn(r.text).includes(url))))return {owned:true};
    if([t.brief,t.title,...t.prs,...t.reports.map(r=>r.text)].some(s=>number.test(s)))candidates.push(t.id);
  }
  return {owned:false,candidates};
}

function coversReview(w,url,reported){
  if(w.url!==url || w.expect!=='review')return false;
  if(w.origin==='cli' && Date.parse(w.at)>=reported)return true;
  return w.since===null?Date.parse(w.at)>reported:Date.parse(w.since)>=reported;
}

export function sealEvents({log,config,limits},task,at,newId,urls){
  const first=Date.parse(task.reports[0].at);
  const needs=task.reports.filter(r=>['need-user','need-external'].includes(r.state));
  const cutoff=Math.max(first,...needs.map(r=>Date.parse(r.at)));
  const current=[...log.waits.values()].filter(w=>!w.closed && w.task===task.id && Date.parse(w.at)>=first);
  const {hints,unresolvedAt}=reviewRequests(task,resolver(config,urls));
  if(unresolvedAt!==null && !current.some(w=>w.kind==='pr' && Date.parse(w.at)>unresolvedAt) &&
     !(log.none.get(task.id)>unresolvedAt))return [];
  const events=[];
  hints.sort((a,b)=>Date.parse(b.since)-Date.parse(a.since));
  for(const {url,since} of hints){
    const reported=Date.parse(since);
    if(current.some(w=>coversReview(w,url,reported)))continue;
    const w=makeAdd({kind:'pr',expect:'review',task:task.id,url,since,origin:'auto',
      what:prId(url)+' のレビュー',then:'レビューを確認する'},newId(),at,limits);
    current.push(w);
    events.push(w);
  }
  if(!hints.length && !current.some(w=>Date.parse(w.at)>first) && !(log.none.get(task.id)>cutoff))return [];
  return [...events,{v:1,op:'seal',at,task:task.id,carried:events.map(w=>w.id)}];
}
