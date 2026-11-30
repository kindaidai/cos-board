import { referencedAsks } from './current-request.js';
import { DELIVERY, REPORT } from '../contract.js';
import { parseAsk, answeredAskNumbers } from '../parse/ask.js';

export function taskAsks({asks, brief, state, currentRequest, report}) {
  const errors=[];
  if (asks?.kind === 'error') errors.push(asks.reason);
  if (asks?.omitted) errors.push('古い問いを省きました');
  const files=asks?.kind === 'list' ? asks.files : [];
  const answered=answeredAskNumbers(brief?.kind === 'text' ? brief.text : '');
  if (state?.requestsTrusted) for (const request of state.requests) {
    if (request.delivery === DELIVERY.CANCELED && !request.reason?.includes('回答済み')) continue;
    for (const n of answeredAskNumbers(request.summary)) answered.add(n);
  }
  if (files.length && brief?.kind !== 'text' && !state?.requestsTrusted) errors.push('答え済みを見分けられません（brief.md と state.md が読めません）');
  const values=files.map(({name,source})=>{
    const number=Number.parseInt(name);
    const parsed=source.kind==='text' ? parseAsk(source.text) : {title:'',question:'',options:[],request:null};
    const done=answered.has(number);
    const malformed=source.kind==='text' && (!parsed.title || !parsed.question);
    const error=done ? null : source.kind!=='text' ? source.reason ?? '問いがありません' : malformed ? '問いの形を読めません' : null;
    if (error) errors.push('ask/'+name+': '+error);
    return {file:name,number,answered:done,stale:false,...parsed,title:parsed.title || 'ask/'+number,
      since:source.mtime ?? null,body:done || error ? null : source.text,error};
  }).sort((a,b)=>a.number-b.number || a.file.localeCompare(b.file));
  // 同じ依頼の問いに一つでも答えていれば、残りも引き続き待ちとして扱う。
  const answeredRequests=new Set(values.filter(a=>a.answered && a.request !== null).map(a=>a.request));
  const references=referencedAsks(report);
  for (const ask of values) {
    ask.stale = ask.request !== null && currentRequest != null && ask.request < currentRequest &&
      !answeredRequests.has(ask.request) && [REPORT.WORKING, REPORT.EXTERNAL, REPORT.DONE].includes(report?.state) &&
      !references.includes(ask.number);
  }
  return {asks:values,askError:errors.length ? errors.join(' / ') : null};
}
