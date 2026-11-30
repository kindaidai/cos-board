export function askState(record) {
  if(record.error)return 'error';
  if(!record.answer)return 'waiting';
  if(record.answer.withdrawn)return 'withdrawn';
  if(record.applied)return 'applied';
  if(record.ack)return 'acked';
  return 'answered';
}
export function heartbeatAlive(heartbeat,leadSession,nowMs) {
  const elapsed=Number(nowMs)-Date.parse(heartbeat?.at);
  return Boolean(heartbeat && leadSession && heartbeat.session===leadSession && elapsed>=0 && elapsed<=6000);
}
