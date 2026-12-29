// 全角を1、半角を0.5として、最長の選択肢に合わせて並べる。
export function choiceSize(texts){
  const width=text=>[...String(text??'')].reduce((n,ch)=>n+(ch.codePointAt(0)<0x2000 || /[\uFF61-\uFF9F]/u.test(ch) ? 0.5 : 1),0);
  const longest=Math.max(0,...texts.map(width));
  return longest<=12?'short':longest<=40?'medium':'long';
}
