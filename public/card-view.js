// カードに必要な表示だけを組み立てる。判定やAPIの値は変えない。
const compact=value=>String(value??'').replace(/\s+/g,' ').trim();
export function cardView(value) {
  const isTask=value.kind==='task';
  const place=value.workspace ? `場所 ${value.workspace.number ?? value.workspace.id}` : '';
  const check=value.needsCheck || value.askError;
  const summary=compact(check ? `要確認: ${check}` : value.latestReport?.text || value.nextAction);
  const panes=value.panes??[];
  return {
    title:isTask ? value.title || value.id : value.workspace.label,
    location:isTask ? [place,value.id].filter(Boolean).join(' · ') : value.isCos ? 'CoS' : place,
    summary,
    badges:[...(value.badges??[]).map(text=>({text})),
      ...(value.diagnostics?.length ? [{text:'読めない行あり',title:value.diagnostics.join('\n')}] : [])],
    asks:(value.asks??[]).filter(ask=>!ask.answered),
    panes:panes.length>=2 || panes.some(pane=>pane.status==='blocked') ? panes : [],
  };
}
