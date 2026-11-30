import { referencedAsks } from './current-request.js';
import { DELIVERY, REPORT } from '../contract.js';
import { parseAsk, answeredAskNumbers } from '../parse/ask.js';
import { askState } from '../answer/state.js';

export function legacyAnswers(brief,state) {
  const answered=answeredAskNumbers(brief?.kind==='text'?brief.text:'');
  if(state?.requestsTrusted)for(const request of state.requests){
    if(request.delivery===DELIVERY.CANCELED&&!request.reason?.includes('回答済み'))continue;
    for(const n of answeredAskNumbers(request.summary))answered.add(n);
  }
  return answered;
}
export function taskAsks({asks,brief,state,currentRequest,report,records=[]}) {
  const errors=[...(records.errors??[])],diagnostics=[];
  if(asks?.kind==='error')errors.push(asks.reason);
  if(asks?.omitted)errors.push('古い問いを省きました');
  const files=asks?.kind==='list'?asks.files:[];
  const answered=legacyAnswers(brief,state),byNumber=new Map(records.map(r=>[r.number,r]));
  if(files.length&&brief?.kind!=='text'&&!state?.requestsTrusted)errors.push('答え済みを見分けられません（brief.md と state.md が読めません）');
  const values=files.map(({name,source,sha256})=>{
    const number=Number.parseInt(name),record=byNumber.get(number),protocol=record?2:1;
    const parsed=source.kind==='text'?parseAsk(source.text):{title:'',question:'',options:[],request:null};
    let status=record?askState(record):answered.has(number)?'legacy-answered':'waiting';
    const mixed=record && !record.answer && answered.has(number);
    if(mixed)diagnostics.push(`ask/${number}: 依頼の形で届いた答えがある（主担当の put 待ち）`);
    if(record?.ambiguous)status='error';
    const done=!['waiting','error'].includes(status);
    const malformed=source.kind==='text'&&(!parsed.title||!parsed.question);
    const error=record?.ambiguous?'名前があいまい':record?.error??(done?null:source.kind!=='text'?source.reason??'問いがありません':malformed?'問いの形を読めません':null);
    if(error){errors.push('ask/'+name+': '+error);if(record)status='error';}
    const isAnswered=!['waiting','error'].includes(status);
    return {file:name,number,answered:isAnswered,stale:false,...parsed,request:record?.open?record.open.request:parsed.request,title:parsed.title||'ask/'+number,
      since:record?.open?.at??source.mtime??null,body:isAnswered||error?null:source.text,error,
      protocol,state:status,openId:record?.open?.openId??null,deadline:record?.open?.deadline??null,
      rewritten:Boolean(record?.open && sha256!==record.open.askSha256),choices:record?.open?.options??[],
      answer:record?.answer?Object.fromEntries(['answerId','by','at','choice','choiceText','note','withdrawn'].map(k=>[k,record.answer[k]])):null,
      canAnswer:false,answerBlocked:null};
  }).sort((a,b)=>a.number-b.number||a.file.localeCompare(b.file));
  const answeredRequests=new Set(values.filter(a=>a.answered&&a.request!==null).map(a=>a.request));
  const references=referencedAsks(report);
  for(const ask of values){
    ask.stale=(ask.protocol===1||(ask.state==='waiting'&&answered.has(ask.number))) && ask.request!==null && currentRequest!=null && ask.request<currentRequest &&
      !answeredRequests.has(ask.request)&&[REPORT.WORKING,REPORT.EXTERNAL,REPORT.DONE].includes(report?.state)&&!references.includes(ask.number);
  }
  return {asks:values,askError:errors.length?errors.join(' / '):null,diagnostics};
}
