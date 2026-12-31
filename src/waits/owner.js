import {makeAdd} from './log.js';
import {prParts,prUrlsIn} from '../parse/pr.js';

export function prId(url){
  const {owner,repo,number}=prParts(url);
  return owner+'/'+repo+'#'+number;
}

// 同名が複数あるときは担当を推測しない。
export function resolver(config,urls){
  const aliases=config.repoAliases??{};
  const repos=new Set([...Object.values(aliases),...Object.keys(config.releaseBranches??{}),
    ...urls.map(url=>prId(url).split('#')[0])]);
  function resolve(name){
    if(Object.hasOwn(aliases,name))return aliases[name];
    if(name.includes('/'))return name;
    for(const suffix of ['/'+name,'-'+name]){
      const matches=[...repos].filter(repo=>repo.endsWith(suffix));
      if(matches.length)return matches.length===1?matches[0]:null;
    }
    if(config.owners?.length===1)return config.owners[0]+'/'+name;
  }
  function links(task){
    return task.prs.flatMap(ref=>{
      if(prParts(ref))return [ref];
      const [name,n]=ref.split('#');
      const repo=resolve(name);
      const url='https://github.com/'+repo+'/pull/'+n;
      return repo && prParts(url)?[url]:[];
    });
  }
  return {resolve,links};
}

function reviewUrls(text,task,refs){
  const urls=prUrlsIn(text);
  if(urls.length)return urls;
  const short=[...text.matchAll(/(?<![\w.-])([A-Za-z0-9][\w.-]*(?:\/[\w.-]+)?)\s*#(\d+)/g)];
  return refs.links(short.length?{prs:short.map(([,name,n])=>name+'#'+n)}:task);
}

export function reviewHints(task,refs){
  const last=new Map();
  for(const r of task.reports)if(r.state!=='note')last.set(r.request,r);
  const hints=[];
  for(const r of last.values()){
    if(r.state!=='need-external' || !/レビュー|review|approve|承認/i.test(r.text))continue;
    for(const url of reviewUrls(r.text,task,refs))hints.push({url,since:r.at,task:task.id});
  }
  return hints;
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
  const refs=resolver(config,urls);
  const events=[];
  const hints=reviewHints(task,refs).sort((a,b)=>Date.parse(b.since)-Date.parse(a.since));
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
