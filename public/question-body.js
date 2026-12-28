// 原文の行末を残し、表示専用のメタデータと本文を分ける。
export function questionBody(source,hasButtons) {
  const lines=source.match(/[^\n]*\n|[^\n]+$/g)??[],metadata=[],body=[];
  let header=true,skip=false,fenced=null;
  for(let i=0;i<lines.length;i++) {
    const line=lines[i],clean=line.replace(/\r?\n$/,'');
    if(!fenced&&/^##[ \t]+全文[ \t]*$/.test(clean)){body.push(...lines.slice(i));break;}
    const marker=/^ {0,3}(`{3,}|~{3,})/.exec(clean)?.[1];
    if(marker){if(!fenced)fenced=marker;else if(marker[0]===fenced[0]&&marker.length>=fenced.length)fenced=null;}
    if(!fenced&&/^#{1,6}[ \t]+/.test(clean)&&!/^# ask\/\d+/.test(clean)){header=false;if(/^#{1,2}[ \t]+/.test(clean))skip=hasButtons&&/^##[ \t]+選択肢[ \t]*$/.test(clean);}
    if(!fenced&&header&&/^(?:# ask\/\d+|-[ \t]+(?:件|依頼|期限|対象|前提|種類|本人)[:：])/.test(clean)){
      const field=/^-[ \t]+(依頼|対象|前提)[:：][ \t]*(.*)$/.exec(clean);
      if(field)metadata.push(field[1]+' '+field[2]);
      continue;
    }
    if(!skip)body.push(line);
  }
  return {metadata:metadata.length?[metadata.join(' · ')]:[],body:body.join('')};
}
