// 判定と回答可否で、同じ主担当の条件を使う。
export function leadAgent({row,state,lead,herdr}) {
  if(!herdr?.ok || !state?.structureTrusted || row.workspace!==state.workspace || typeof lead!=='string' || !lead.trim())return null;
  const candidates=herdr.agents.filter(a=>a.name===row.id),agent=candidates[0];
  return candidates.length===1 && agent.pane_id===state.lead?.pane && agent.workspace_id===state.workspace && agent.agent==='claude' &&
    (agent.agent_session==null || agent.agent_session==='' || agent.agent_session===lead) ? agent : null;
}
