import {parseAskHeader} from '../parse/ask.js';
import {ANSWER} from '../contract.js';
import {selfTellOption} from '../judge/wait-contact.js';
const section=(text,name)=>new RegExp('^## '+name+'[ \\t]*\\n([\\s\\S]*?)(?=^#{1,2}\\s|$(?![\\s\\S]))','m').exec(text)?.[1]?.trim() ?? '';
const length=text=>[...text].length;
// 引用内のフェンスは、その引用の外へ出た時点で終わる。
function unquote(line,limit=Infinity) {
  let depth=0;
  while(depth<limit) {
    const prefix=/^[ \t\u3000]*>[ \t\u3000]?/.exec(line);
    if(!prefix)break;
    line=line.slice(prefix[0].length);depth++;
  }
  return {text:line,depth};
}
// コードの例を除き、本人の印らしい行を見落とさず公開時に止める。
function hasPersonMarker(text) {
  let fence=null;
  for(const line of text.split('\n')) {
    if(fence) {
      const scoped=unquote(line,fence.depth);
      if(scoped.depth===fence.depth) {
        const marker=/^(`{3,}|~{3,})(.*)$/.exec(scoped.text.trimStart());
        if(marker&&marker[1][0]===fence.marker[0]&&marker[1].length>=fence.marker.length&&!marker[2].trim())fence=null;
        continue;
      }
      fence=null;
    }
    const quoted=unquote(line),content=quoted.text.trimStart();
    const marker=/^(`{3,}|~{3,})(.*)$/.exec(content);
    if(marker){fence={marker:marker[1],depth:quoted.depth};continue;}
    if(/^(?:[-*+][ \t\u3000]*)?(?:\*\*)?本人(?:\*\*)?[ \t\u3000]*[:：]/.test(content))return true;
  }
  return false;
}
export function parseAskContract(source) {
  const text=source.replace(/\r\n/g,'\n');
  const fail=reason=>({ok:false,reason});
  const title=(/^#{1,6}\s+(.+)$/m.exec(text)?.[1] ?? '').replace(/^ask\/\d+(?:\s*[:：]\s*|\s+|$)/,'').trim();
  if(!title || length(title)>ANSWER.limits.title)return fail('題が空か長すぎます');
  const {form,paneOnly,error}=parseAskHeader(text);
  if(error)return fail(error);
  if(!paneOnly&&hasPersonMarker(text))return fail('本人の印は、最初の見出し（## ）より前に『- 本人: pane』と書いてください');
  const question=section(text,form==='work'?'作業':'問い');
  if(!question || length(question)>ANSWER.limits.question)return fail('問いが空か長すぎます');
  if(form==='work'&&/^## 選択肢[ \t]*(?:\n|$)/m.test(text))return fail('作業に選択肢は書けません');
  const lines=section(text,'選択肢').split('\n').map(s=>s.trim()).filter(Boolean);
  if(form!=='work'&&(lines.length<2 || lines.length>8))return fail('選択肢は 2〜8 個必要です');
  const numbered=lines.every(l=>/^\d+\.\s+/.test(l));
  const bulleted=lines.every(l=>/^[-*+]\s+/.test(l));
  if(!numbered && !bulleted)return fail('選択肢の形式が混ざっているか読めません');
  const options=form==='work'?ANSWER.workOptions.map(option=>({...option})):[];
  for(const [i,line] of (form==='work'?[]:lines).entries()) {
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
  return {ok:true,value:{title,question,options,request,deadline,form,paneOnly}};
}

export function subjectProblem(text) {
  const {subject}=parseAskHeader(text);
  if(!subject)return '件がありません。最初の見出し（## ）より前に『- 件: <誰の・何の件か>』を 1 行書いてください（例: 谷口さんの依頼: 赤のサンクスカードの当選者に 3,000pt を配る）';
  if(length(subject)>ANSWER.limits.subject)return '件が長すぎます（100 字まで）';
  return null;
}

export function selfTellOptions(value) {
  return value.form==='work' ? [] : value.options.filter(({text})=>selfTellOption(text));
}
export function selfTellProblem(value) {
  const [option]=selfTellOptions(value);
  if(!option)return null;
  return '選択肢 '+option.id+' は、本人が相手に伝える・頼む形です。名前を「自分で伝える: いつ・どう伝えたかを補足に書いてください」にしてください。Claude が送る案は [Slack] の問いにして、## 全文 に文面を書きます';
}
