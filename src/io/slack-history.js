import {LIMITS} from '../contract.js';
import {parseSlackFeed} from '../parse/slack-feed.js';
import {listSafe,readSafe} from './read-sources.js';

const postingDay=id=>new Date(Number(id.split(':')[1].slice(0,10))*1000+9*3600000).toISOString().slice(0,10);

/** @returns {Promise<Map<string,import('../contract.js').CheckSlackRecord>>} */
export async function readSlackHistory(cosRoot,triage,feed){
 const history=new Map(),targets=new Map();
 if(!triage.ok||triage.since===null)return history;
 for(const [id,mark] of triage.marks)if(mark.kind==='ask')targets.set(id,postingDay(id));
 if(feed?.kind==='list')for(const {id} of feed.records)targets.delete(id);
 if(!targets.size)return history;
 const dirs=['slack','feed'],list=await listSafe(cosRoot,dirs);
 if(list.kind!=='list')return history;
 const names=list.names.filter(name=>/^\d{4}-\d\d-\d\d\.jsonl$/.test(name)).sort().slice(-LIMITS.slackHistoryFiles).reverse();
 if(names.length<=LIMITS.slackFeedFiles)return history;
 const files=new Map();
 for(const [i,name] of names.entries()){
  // 直近に本体がある件を除く。差分しかない件は古い本体と合わせて読み直す。
  if(i===LIMITS.slackFeedFiles&&!feed)for(const [id,rows] of files){
   if(parseSlackFeed(rows).value.length){targets.delete(id);files.delete(id);}
  }
  for(const [id,day] of targets)if(day>name.slice(0,10))targets.delete(id);
  if(!targets.size)break;
  const source=await readSafe(cosRoot,dirs,name,{maxBytes:LIMITS.slackFeedBytes});
  if(source.kind!=='text')break;
  const lines=source.text.split('\n');lines.pop();
  for(const line of lines){
   const id=/"id"\s*:\s*"([^"]+)"/.exec(line)?.[1];
   if(!targets.has(id))continue;
   if(!files.has(id))files.set(id,[]);
   const rows=files.get(id);
   if(rows[0]?.name!==name)rows.unshift({name,text:''});
   rows[0].text+=line+'\n';
  }
 }
 for(const [id,rows] of files){
  const [record]=parseSlackFeed(rows).value;
  if(record?.id===id)history.set(id,record);
 }
 return history;
}
