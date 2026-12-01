import {LIMITS} from '../contract.js';
const rank=item=>item.handled?2:item.reference?1:0;
const day=value=>new Date(+new Date(value)+9*3600000).toISOString().slice(0,10);
export function buildSlackFeed({source,seen,titles,markBlocked,now}){
  if(!source||source.kind==='missing')return null;if(source.kind==='error')return {ok:false,reason:source.reason};
  const items=source.records.map(record=>({...record,related:record.related===null?null:record.related.map(id=>({id,title:titles.get(id)??null})),seen:seen.has(record.id),handled:record.replied||record.reacted||seen.has(record.id)}))
    .map(item=>({...item,reference:!item.handled&&(item.needs==='other'||item.needs==='fyi')}))
    .filter(item=>!item.handled&&!item.reference||day(item.postedUntil??item.postedAt)===day(now)||item.seen&&day(seen.get(item.id))===day(now))
    .sort((a,b)=>rank(a)-rank(b)||Date.parse(b.postedUntil??b.postedAt)-Date.parse(a.postedUntil??a.postedAt)||(a.id<b.id?-1:a.id>b.id?1:0));
  const problems=[...source.fileProblems.map(p=>`${p.file}: ${p.reason}`),...source.errors.filter(p=>p.file===source.newest).map(p=>`${p.file} ${p.line} 行: ${p.message}`)].slice(0,LIMITS.slackProblems);
  return {ok:true,items:items.slice(0,LIMITS.slackItems),omitted:Math.max(0,items.length-LIMITS.slackItems),problems,problemCount:source.fileProblems.length+source.errors.length,canMark:markBlocked===null,markBlocked};
}
