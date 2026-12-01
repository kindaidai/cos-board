import {prStageOf} from '../contract.js';

export function prStage({url,entry,problem,enabled,settled,now}) {
  const github=enabled?entry?.status??null:null;
  const checkedAt=github?entry.checkedAt:null;
  const readReason=enabled?(problem||entry?.error||null):null;
  const read=!enabled?'off':readReason?'error':!github?'loading':github.state!=='merged'&&+now-Date.parse(checkedAt)>300000?'stale':'ok';
  return {url,read,readReason,checkedAt,github,settled,...prStageOf(github,settled)};
}
