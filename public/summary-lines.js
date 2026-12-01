// 表示専用。入力や報告データを書き換えず、描画方法にも依存しない。
export function summaryLines(text) {
  const source=String(text??'');
  if(!source)return [];
  const labels=[...source.matchAll(/(?<=^|[\s】])(?:聞かれたこと|聞いていること|問い|答え|回答|結論|注意|根拠|理由|次)[:：]/gu)];
  if(labels.length<2)return [source];
  const starts=[0,...labels.slice(1).map(match=>match.index)];
  return starts.flatMap((start,index)=>{
    const line=source.slice(start,starts[index+1]??source.length).trim();
    return line.split(/\s+-\s+/u).map((part,n)=>n?'• '+part.trim():part.trim()).filter(Boolean);
  });
}
