export function pairTransition(state,event) {
  if(event.type==='required')return {phase:'required',generation:state.generation+1,error:''};
  if(event.generation!==undefined&&event.generation!==state.generation)return state;
  if(event.type==='submit'&&state.phase==='required')return {...state,phase:'submitting',error:''};
  if(event.type==='failed'&&state.phase==='submitting')return {...state,phase:'required',error:event.error};
  if(event.type==='paired'&&state.phase==='submitting')return {...state,phase:'ready',error:''};
  return state;
}
export function pollSettings(hostname) {
  const remote=Boolean(hostname&&!['127.0.0.1','localhost'].includes(hostname));
  return {remote,interval:remote?10000:1000,timeout:remote?15000:5000};
}
