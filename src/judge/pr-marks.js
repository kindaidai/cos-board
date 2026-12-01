import {LIMITS} from '../contract.js';
import {mergeAskPr} from '../parse/ask.js';

export function mergeVerdicts({asks=[],files=[]}) {
  const recent=new Set(files.map(f=>Number.parseInt(f.name)).sort((a,b)=>b-a).slice(0,LIMITS.askFiles));
  return asks.flatMap(ask=>{
    const source=files.find(f=>f.name===ask.file)?.source;
    const url=source?.kind==='text'?mergeAskPr(source.text):null;
    if(!url)return [];
    const waiting=ask.state==='waiting';
    const positive=ask.protocol===2&&ask.form==='work'&&ask.rewritten===false&&ask.stale===false&&ask.error===null&&
      (waiting||['answered','acked','applied'].includes(ask.state)&&ask.answer?.choice===1&&recent.has(ask.number));
    return [{url,at:ask.answer?.at??ask.since,positive,waiting:positive&&waiting,number:ask.number}];
  });
}
export function settledUrls(verdicts) {
  const latest=new Map();
  for(const verdict of verdicts){
    const previous=latest.get(verdict.url);
    const at=Date.parse(verdict.at)||0, before=Date.parse(previous?.at)||0;
    if(!previous||at>before||at===before&&!verdict.positive)latest.set(verdict.url,verdict);
  }
  return new Set([...latest.values()].filter(v=>v.positive).map(v=>v.url));
}
