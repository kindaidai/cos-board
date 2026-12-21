// 判定と回答可否で、同じ主担当の条件を使う。
// leadHerdr は tasks/<ID>/lead.herdr の 1 行目。アカウントを替えて会話をコピーした子は、Herdr の見る ID だけが新しくなり、
// 子の中の ID（lead。cos-report・cos-answer が照らす）は元のまま残る。どちらの ID でも主担当と認める。
export const isLeadSession=(session,lead,leadHerdr)=>session===lead||(typeof leadHerdr==='string'&&leadHerdr!==''&&session===leadHerdr);
export function leadAgent({row,state,lead,leadHerdr=null,herdr}) {
  if(!herdr?.ok || !state?.structureTrusted || !row.workspace || row.workspace!==state.workspace || typeof lead!=='string' || !lead.trim())return null;
  const candidates=herdr.agents.filter(a=>a.name===row.id),agent=candidates[0];
  return candidates.length===1 && agent.pane_id===state.lead?.pane && agent.workspace_id===state.workspace && agent.agent==='claude' &&
    (agent.agent_session==null || agent.agent_session==='' || isLeadSession(agent.agent_session,lead,leadHerdr)) ? agent : null;
}
