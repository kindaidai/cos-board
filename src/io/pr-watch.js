import {prFromUrl} from '../parse/pr.js';
import {buildPrQuery,parsePrResponse} from '../parse/pr-status.js';

export function createPrWatch({gh,now=Date.now,log=console.log}) {
  const cache=new Map(),logged=new Set();
  let ghMissing=false;
  let problem=null,rate=null,pending=null,lastStart=-Infinity,retryAt=0,failures=0,quotaUntil=0;
  const setProblem=value=>{
    problem=value;
    if(value&&!logged.has(value)){logged.add(value);log(`GitHub: ${value} ${JSON.stringify(rate)}`);}
  };
  async function read(urls) {
    let result;
    try{
      const raw=await gh(buildPrQuery(urls));
      ghMissing=raw.kind==='missing';
      result=raw.kind==='missing'?{problem:'gh が見つかりません'}:raw.kind==='timeout'?{problem:'タイムアウト'}:parsePrResponse(raw,urls);
    }catch{ghMissing=false;result={problem:'取得に失敗しました'};}
    const time=+now();
    if(result.rate){
      rate=result.rate;
      quotaUntil=rate.remaining<500?Math.min(Date.parse(rate.resetAt),time+3600000):0;
    }
    for(const [url,value] of result.results??[]){
      const entry=cache.get(url);
      if(!entry)continue;
      if(value.status){
        const status=value.status;
        entry.unknown=status.state==='open'&&status.conflict==='unknown'?entry.unknown+1:0;
        entry.status=status;entry.checkedAt=new Date(time).toISOString();entry.error=null;
        entry.due=time+(status.state==='merged'?Infinity:status.state==='closed'?600000:entry.unknown>0&&entry.unknown<=3?5000:60000);
      }else{entry.error=value.error;entry.due=time+600000;entry.unknown=0;}
    }
    if(result.problem){retryAt=time+[30000,60000,120000,300000][Math.min(failures++,3)];setProblem(result.problem);}
    else{failures=0;retryAt=0;setProblem(null);}
    if(quotaUntil>time){retryAt=Math.max(retryAt,quotaUntil);setProblem('利用枠が少ないため止めています');}
  }
  function request(values) {
    const time=+now();
    for(const [url,entry] of cache)if(time-entry.seen>3600000)cache.delete(url);
    const urls=[...new Set(values.filter(url=>prFromUrl(url)))];
    for(const url of urls){
      if(!cache.has(url))cache.set(url,{status:null,error:null,checkedAt:null,due:-Infinity,seen:time,unknown:0});
      cache.get(url).seen=time;
    }
    if(pending||time-lastStart<5000||time<retryAt)return;
    const due=urls.filter(url=>cache.get(url).due<=time).sort((a,b)=>{
      const x=cache.get(a),y=cache.get(b),unreadX=x.due===-Infinity,unreadY=y.due===-Infinity;
      if(unreadX||unreadY)return unreadX===unreadY?0:unreadX?-1:1;
      return x.due-y.due||a.localeCompare(b);
    }).slice(0,20);
    if(!due.length)return;
    lastStart=time;
    pending=read(due).finally(()=>{pending=null;});
  }
  return {request,snapshot:()=>({problem,ghMissing,rate:rate?{...rate}:null,entries:new Map([...cache].map(([url,e])=>[url,{status:e.status?{...e.status}:null,error:e.error,checkedAt:e.checkedAt}]))}),idle:()=>pending??Promise.resolve()};
}
