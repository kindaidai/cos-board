import {findAsk} from './turn-view.js';
const unknown='打ち込めたか分かりません。場所を開いて確かめてください。ボードからは送り直せません';
export function createPaneSendStore(){const values=new Map();return {get:key=>values.get(key),set:(key,value)=>values.set(key,value)};}
export function paneSendState({board,turn,local,openedToken}){
 const base={kind:'hidden',message:'',canSubmit:false,token:null,paneId:null,workspace:null,leadStatus:'unknown',ask:null};
 if(!board?.canPaneSend||turn?.kind!=='ask'||!turn.taskId||turn.taskId==='cos')return base;
 const {card,ask}=findAsk(board,turn),view=ask?.paneSend;if(!view)return base;
 const result={...base,token:view.token,paneId:view.paneId,workspace:card.workspace,leadStatus:card.panes?.find(p=>p.role==='lead')?.status??'unknown',ask};
 const show=(kind,message,canSubmit=false)=>({...result,kind,message,canSubmit});
 if(local?.phase==='sending')return show('sending','打ち込んでいます…');
 if(local?.phase==='sent'||view.attempt?.state==='sent')return show('sent',local?.message||'ボードから打ち込み済みです。続きは場所を開いて確かめてください');
 if(local?.phase==='unknown'||view.attempt?.state==='unknown')return show('unknown',unknown);
 if(openedToken&&(openedToken!==view.token||!view.sendable))return show('changed','問いか宛先が変わりました。開き直してください');
 if(!view.sendable)return show('blocked',view.reason);
 if(!['idle','done'].includes(result.leadStatus))return show('lead-busy',result.leadStatus==='blocked'?'主担当が許可の確認で止まっています。先にその確認に答えてください':'主担当が動いているか状態を読めません。場所を開いて確かめてください');
 return show('ready',local?.message??'',true);
}
export async function submitPaneSend({store,send,token,body}){
 if(['sending','sent','unknown'].includes(store.get(token)?.phase))return;
 store.set(token,{phase:'sending',message:'打ち込んでいます…'});
 try{
  const response=await send(body),{status,body:data}=response;if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
  if(status===200&&(data.sent!==true||typeof data.moved!=='boolean'))throw Error();
  if(status===200)store.set(token,{phase:'sent',message:data.moved?'打ち込みました。主担当が動き出しました。答えの記録は主担当が行います':'打ち込みましたが、主担当が動き出したのを確かめられません。場所を開いて確かめてください'});
  else if(status===409&&['already_sent','send_unknown'].includes(data.reason))store.set(token,{phase:data.reason==='already_sent'?'sent':'unknown',message:data.error});
  else if([400,403,404,409].includes(status)||status===502&&data.sent===false)store.set(token,{phase:'failed',message:data.error??'打ち込めませんでした'});
  else store.set(token,{phase:'unknown',message:unknown});
 }catch{store.set(token,{phase:'unknown',message:unknown});}
}
