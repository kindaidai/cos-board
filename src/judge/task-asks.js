import {macRequired} from '../parse/mac-required.js';
import { referencedAsks } from './current-request.js';
import { DELIVERY, REPORT } from '../contract.js';
import { parseAsk, answeredAskNumbers, directlyAnsweredAskNumbers } from '../parse/ask.js';
import { askState } from '../answer/state.js';

export function legacyAnswers(brief,state,reports=[],records=[]) {
  const answered=answeredAskNumbers(brief?.kind==='text'?brief.text:'');
  if(state?.requestsTrusted)for(const request of state.requests){
    if(request.delivery===DELIVERY.CANCELED&&!request.reason?.includes('回答済み'))continue;
    for(const n of answeredAskNumbers(request.summary))answered.add(n);
  }
  // 報告の回答印は旧方式だけに使い、公開済みの問いの混在診断にも含めない。
  const opened=new Set(records.map(record=>record.number));
  for(const report of reports){
    if(![REPORT.WORKING,REPORT.DONE].includes(report.state))continue;
    for(const n of directlyAnsweredAskNumbers(report.text))if(!opened.has(n))answered.add(n);
  }
  return answered;
}
export function taskAsks({asks,brief,state,currentRequest,report,reports=[],records=[],legacy=true}) {
  const errors=[...(records.errors??[])],diagnostics=[];
  if(asks?.kind==='error')errors.push(asks.reason);
  const files=asks?.kind==='list'?asks.files.filter(file=>legacy||records.some(r=>r.number===Number.parseInt(file.name))):[];
  const answered=legacy?legacyAnswers(brief,state,reports,records):new Set(),byNumber=new Map(records.map(r=>[r.number,r]));
  if(legacy&&files.length&&brief?.kind!=='text'&&!state?.requestsTrusted)errors.push('答え済みを見分けられません（brief.md と state.md が読めません）');
  const values=files.map(({name,source,sha256})=>{
    const number=Number.parseInt(name),record=byNumber.get(number),protocol=record?2:1;
    const parsed=source.kind==='text'?parseAsk(source.text):{subject:null,title:'',question:'',options:[],request:null};
    let status=record?askState(record):answered.has(number)?'legacy-answered':'waiting';
    const mixed=record && !record.answer && answered.has(number);
    if(mixed)diagnostics.push(`ask/${number}: 依頼の形で届いた答えがある（主担当の put 待ち）`);
    if(record?.ambiguous)status='error';
    const done=!['waiting','error'].includes(status);
    const malformed=source.kind==='text'&&(!parsed.title||!parsed.question);
    const error=record?.ambiguous?'名前があいまい':record?.error??(done?null:source.kind!=='text'?source.reason??'問いがありません':malformed?'問いの形を読めません':null);
    if(error){errors.push('ask/'+name+': '+error);if(record)status='error';}
    const isAnswered=!['waiting','error'].includes(status);
    const form=record?.open?(record.open.form??'question'):(parsed.form??'question');
    return {needsMac:form==='work'&&status==='waiting'&&!error&&macRequired(source.text),file:name,number,answered:isAnswered,stale:false,...parsed,form,paneOnly:Boolean(record?.open?.paneOnly||parsed.paneOnly),request:record?.open?record.open.request:parsed.request,title:parsed.title||'ask/'+number,
      since:record?.open?.at??source.mtime??null,body:isAnswered||error?null:source.text,error,
      protocol,state:status,openId:record?.open?.openId??null,deadline:record?.open?.deadline??null,
      rewritten:Boolean(record?.open && sha256!==record.open.askSha256),choices:record?.open?.options??[],
      answer:record?.answer?Object.fromEntries(['answerId','by','at','choice','choiceText','note','withdrawn',...(record.answer.auto?['auto']:[])].map(k=>[k,record.answer[k]])):null,
      canAnswer:false,answerBlocked:null};
  }).sort((a,b)=>a.number-b.number||a.file.localeCompare(b.file));
  const answeredRequests=new Set(values.filter(a=>a.answered&&a.request!==null).map(a=>a.request));
  const references=referencedAsks(report);
  for(const ask of values){
    ask.stale=legacy&&(ask.protocol===1||(ask.state==='waiting'&&answered.has(ask.number))) && ask.request!==null && currentRequest!=null && ask.request<currentRequest &&
      !answeredRequests.has(ask.request)&&[REPORT.WORKING,REPORT.EXTERNAL,REPORT.DONE].includes(report?.state)&&!references.includes(ask.number);
  }
  return {asks:values,askError:errors.length?errors.join(' / '):null,diagnostics};
}
