const listMarker=/^(?:[-*+]|\d+[.)])[ \t]+/;

// 判定には開始・終了行も含め、閉じ忘れたフェンスは末尾まで読む。
export function* askCodeLines(text){
  let fence=null,blank=false,indented=false,inList=false;
  for(const line of text.split(/\r?\n/)){
    const content=line.replace(/^(?:[ \t]*>[ \t]?)+/,'');
    const trimmed=content.trimStart();
    if(fence){
      yield line;
      const close=/^(`{3,}|~{3,})\s*$/.exec(trimmed);
      if(close?.[1].startsWith(fence))fence=null;
      continue;
    }
    if(!trimmed){blank=true;continue;}
    const item=listMarker.test(trimmed);
    if(item||content===trimmed)inList=item;
    const code=trimmed.replace(/^(?:(?:[-*+]|\d+[.)])[ \t]+|>[ \t]*)+/,'');
    fence=/^(`{3,}|~{3,})/.exec(code)?.[1];
    indented=!fence&&!inList&&(blank||indented)&&/^(?: {4}| {0,3}\t)/.test(content);
    if(fence||indented||code.startsWith('! '))yield line;
    blank=false;
  }
}
