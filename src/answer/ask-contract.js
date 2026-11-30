import {ANSWER} from '../contract.js';
const section=(text,name)=>new RegExp('^## '+name+'[ \\t]*\\n([\\s\\S]*?)(?=^#{1,2}\\s|$(?![\\s\\S]))','m').exec(text)?.[1]?.trim() ?? '';
const length=text=>[...text].length;
export function parseAskContract(source) {
  const text=source.replace(/\r\n/g,'\n');
  const fail=reason=>({ok:false,reason});
  const title=(/^#{1,6}\s+(.+)$/m.exec(text)?.[1] ?? '').replace(/^ask\/\d+(?:\s*[:：]\s*|\s+|$)/,'').trim();
  if(!title || length(title)>ANSWER.limits.title)return fail('題が空か長すぎます');
  const question=section(text,'問い');
  if(!question || length(question)>ANSWER.limits.question)return fail('問いが空か長すぎます');
  const lines=section(text,'選択肢').split('\n').map(s=>s.trim()).filter(Boolean);
  if(lines.length<2 || lines.length>8)return fail('選択肢は 2〜8 個必要です');
  const numbered=lines.every(l=>/^\d+\.\s+/.test(l));
  const bulleted=lines.every(l=>/^[-*+]\s+/.test(l));
  if(!numbered && !bulleted)return fail('選択肢の形式が混ざっているか読めません');
  const options=[];
  for(const [i,line] of lines.entries()) {
    if(numbered && Number(/^(\d+)/.exec(line)[1])!==i+1)return fail('選択肢の番号が連続していません');
    const value=line.replace(numbered ? /^\d+\.\s+/ : /^[-*+]\s+/,'').replace(/\*\*/g,'').trim();
    if(!value || length(value)>500)return fail('選択肢が空か長すぎます');
    options.push({id:i+1,text:value,recommended:value.includes('推奨')});
  }
  const header=text.split(/^##[ \t]+/m)[0];
  const requestLine=/^\s*-\s*依頼\s*[:：]\s*(.*)$/m.exec(header);
  let request=null;
  if(requestLine){
    const match=/^(\d+)(?![\dA-Za-z.])/.exec(requestLine[1].trim());
    if(!match || !Number.isSafeInteger(Number(match[1])))return fail('依頼番号を読めません');
    request=Number(match[1]);
  }
  const deadlineLine=/^\s*-\s*期限\s*[:：]\s*(.*)$/m.exec(header);
  let deadline=null;
  if(deadlineLine){
    const value=deadlineLine[1].trim();
    if(!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(value))return fail('期限を読めません');
    const local=value.replace(' ','T')+':00.000Z';const ms=Date.parse(local);
    if(!Number.isFinite(ms)||new Date(ms).toISOString()!==local)return fail('期限を読めません');
    deadline=new Date(ms-9*3600000).toISOString();
  }
  return {ok:true,value:{title,question,options,request,deadline}};
}
