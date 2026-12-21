import {CHECK} from '../contract.js';
import {readSafe} from '../io/read-sources.js';
import {buildPrFactsQuery,parsePrFactsResponse} from '../parse/pr-status.js';

export async function readPrCache(root){
 const facts=new Map();
 try{
  const source=await readSafe(root,[],'check-pr.json');
  if(source.kind!=='text')return facts;
  const data=JSON.parse(source.text);
  if(data?.version!==1 || !data.facts || Array.isArray(data.facts))return facts;
  for(const [url,fact] of Object.entries(data.facts)){
   if(!['open','merged','closed'].includes(fact?.state)||typeof fact.mine!=='boolean')continue;
   if(typeof fact.at!=='string'||!fact.at.endsWith('Z')||!Number.isFinite(Date.parse(fact.at)))continue;
   facts.set(url,{state:fact.state,mine:fact.mine,at:fact.at});
  }
 }catch{} // 控えが無い、または壊れているときは取り直す。
 return facts;
}

// unreadable で再検査しても、失敗した問い合わせを同じ実行中に繰り返さない。
export function createPrFacts(facts,gh){
 let attempted=false;
 const selected=urls=>urls.filter(url=>facts.has(url)).map(url=>[url,facts.get(url)]);
 return {
  async read(urls,now){
   const pending=urls.filter(url=>{
    const fact=facts.get(url);
    return !fact || (fact.state!=='merged' && Number(now)-Date.parse(fact.at)>CHECK.prFactsTtlMs);
   }).slice(0,50);
   if(gh && !attempted && pending.length){
    attempted=true;
    let result;
    try{result=parsePrFactsResponse(await gh(buildPrFactsQuery(pending)),pending);}catch{}
    // 全体の失敗は古い控えを保ち、個別に読めなかった PR だけ消す。
    if(result)for(const [url,fact] of result){
     if(fact)facts.set(url,{...fact,at:now.toISOString()});
     else facts.delete(url);
    }
   }
   // 読めない間に古くなりすぎた控えは、状態不明として扱う。マージ済みは変わらないので使い続ける。
   return new Map(selected(urls)
    .filter(([,fact])=>fact.state==='merged' || Number(now)-Date.parse(fact.at)<=CHECK.prFactsMaxAgeMs)
    .map(([url,{state,mine}])=>[url,{state,mine}]));
  },
  snapshot(now){
   const cutoff=Number(now)-CHECK.prFactsRetentionMs;
   return {version:1,facts:Object.fromEntries([...facts].filter(([,fact])=>Date.parse(fact.at)>=cutoff))};
  },
 };
}
