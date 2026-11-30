// 表示用の構造解析。解析成功は、キーを安全に送れる証明ではない。
const hidden = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufffd\u{e0000}-\u{e007f}\p{Default_Ignorable_Code_Point}]/u;
const omitted = line => /^(?:…|\.\.\.|⋮)|(?:…|\.\.\.|⋮)$/.test(line.trim()) || /\[\+\d+ lines?\]|\+\d+ lines?|\(\d+ more lines?\)/.test(line);
// 端末のセル幅。結合文字は0桁、全角文字・絵文字は2桁として数える。
const screenWidth = line => [...line].reduce((width,char)=>width+(/\p{Mark}/u.test(char)?0:/[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]|\p{Extended_Pictographic}/u.test(char)?2:1),0);
const topMissing = '確認の上の部分が画面の外です。pane で確かめてください';
export function parsePermissionScreen(text) {
  const fail=reason=>({ok:false,reason});
  if(typeof text!=='string')return fail('画面を読めません');
  const raw=text.replace(/\r\n/g,'\n').split('\n');
  while(raw.length && /^ *$/.test(raw.at(-1)))raw.pop();
  if(raw.length>=200 || raw.some(line=>[...line].length>2000))return fail('画面が長すぎて読めません');
  const lines=raw.map(line=>line.replace(/\s+$/u,''));
  let i=lines.length-1;
  if(!/^ Esc to cancel · Tab to amend(?: · .*)?$/.test(lines[i--]??''))return fail('最後の行が想定と違います');
  if(i<0)return fail(topMissing);
  if(lines[i--]!=='')return fail('選択肢の下に空行がありません');
  const options=[];
  let selected=0,match;
  while((match=/^ ([❯ ]) ([1-9])\. (\S.*)$/.exec(lines[i]??''))){
    const [,cursor,number,text]=match;
    selected+=Number(cursor==='❯');
    options.unshift({number:Number(number),text,kind:text==='Yes'?'once':text==='No'?'deny':text.startsWith('Yes, ')?'widen':null});i--;
  }
  if(selected!==1 || ![2,3].includes(options.length) || options.some((o,n)=>o.number!==n+1) || options.map(o=>o.kind).join(',')!==(options.length===2?'once,deny':'once,widen,deny'))return fail('選択肢の並びが想定と違います');
  if(i<0)return fail(topMissing);
  if(lines[i--]!==' Do you want to proceed?')return fail('問いの文言が想定と違います');
  if(i<0)return fail(topMissing);
  if(lines[i--]!=='')return fail('問いの上に空行がありません');
  const ordinary=line=>/^ \S/.test(line??'')&&!line.startsWith(' │')&&!/^[─╌]+$/.test(line.trim());
  const notice=[];
  while(ordinary(lines[i]))notice.unshift(lines[i--].slice(1));
  if(notice.some(omitted)||omitted(lines[i]??''))return fail('コマンドが省略されています');
  if(notice.length>12)return fail('注意書きが長すぎます');
  if(i<0)return fail(topMissing);
  const dash=lines[i--];
  if(!/^╌{10,}$/.test(dash??''))return fail('コマンドの下の線が読めません');
  const command=[];
  while(lines[i]===' │'||lines[i]?.startsWith(' │ '))command.unshift(lines[i--].slice(3));
  if(i<0)return fail(topMissing);
  if(!command.length || lines[i--]!==dash)return fail('コマンドや線の形が想定と違います');
  // 見出しと同じ文言の説明も許すため、文言ではなく上の境界まで読む。
  const headingBlock=[];
  while(ordinary(lines[i]))headingBlock.unshift(lines[i--]);
  if(omitted(lines[i]??''))return fail('コマンドが省略されています');
  const header=/^ Bash command(?: · from the (\S.*) agent)?$/.exec(headingBlock.shift()??'');
  if(i<0)return fail(topMissing);
  if(!header)return fail('ツールの見出しが想定と違います');
  const description=headingBlock.map(line=>line.slice(1));
  if(description.some(omitted))return fail('コマンドが省略されています');
  if(description.length>3)return fail('説明が長すぎます');
  const top=lines[i];
  if(!/^─+$/.test(top??''))return fail(topMissing);
  if(top.length!==dash.length)return fail('線の長さが揃っていません');
  if([...command,...description,...notice].some(omitted))return fail('コマンドが省略されています');
  if(raw.slice(i+1).some(line=>hidden.test(line)))return fail('画面に見えない文字が含まれています');
  // 左の『 │ 』3桁と右の余白1桁を除く。
  const mayWrap=command.some(line=>screenWidth(line)>=dash.length-4);
  return {ok:true,mayWrap,tool:'Bash command',origin:header[1]??null,description,command,notice,question:'Do you want to proceed?',options};
}
