import {findAsk} from './turn-view.js';
const time=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const unknown='打ち込めたか分かりません。場所を開いて確かめてください。ボードからは送り直せません';
export function createPaneSendStore(){const values=new Map();return {get:key=>values.get(key),set:(key,value)=>values.set(key,value)};}
export function paneSendState({board,turn,local,openedToken}){
 const base={kind:'hidden',message:'',canCancel:false,canSubmit:false,token:null,paneId:null,workspace:null,leadStatus:'unknown',ask:null};
 if(!board?.canPaneSend||turn?.kind!=='ask'||!turn.taskId||turn.taskId==='cos')return base;
 const {card,ask}=findAsk(board,turn),view=ask?.paneSend;if(!view)return base;
 const result={...base,token:view.token,paneId:view.paneId,workspace:card.workspace,leadStatus:card.panes?.find(p=>p.role==='lead')?.status??'unknown',ask};
 const show=(kind,message,canSubmit=false)=>({...result,kind,message,canSubmit});
 if(local?.phase==='sending')return show('sending','打ち込んでいます…');
 if(local?.phase==='cancelling')return show('cancelling','取り消しています…');
 const stale=local?.at&&board.generatedAt<=local.at;
 const queued=stale?(local.phase==='queued'?local:null):view.queued;
 const resendable=view.attempt?.resendable;
 if(local?.phase==='sent'||(view.attempt?.state==='sent'&&!resendable))return show('sent',local?.message||'ボードから打ち込み済みです。続きは場所を開いて確かめてください');
 if(view.attempt?.state==='unknown')return show('unknown',unknown);
 if(queued){
  const message=local?.phase==='queued'&&local.message;
  return {...show('queued',message||'予約中です。主担当の手が空いたら届きます。画面は閉じてかまいません'),canCancel:true,token:queued.token??openedToken??view.token,queueId:queued.queueId};
 }
 if(local?.phase==='unknown')return show('unknown',unknown);
 if(openedToken&&(openedToken!==view.token||!view.sendable))return show('changed','問いか宛先が変わりました。開き直してください');
 if(!view.sendable)return show('blocked',view.reason);
 if(resendable&&['working','blocked'].includes(result.leadStatus))return show('lead-busy','主担当が動いています。止まったら続けて送れます');
 if(view.queueable&&['working','blocked'].includes(result.leadStatus)){
  const message=result.leadStatus==='blocked'?'主担当が許可の確認で止まっています。予約すると、確認が済んで手が空いたときに届きます':'主担当は作業中です。予約すると、手が空いたときにボードのサーバーが打ち込みます。画面は閉じてかまいません';
  return show('reserve',local?.message||message,true);
 }
 if(!['idle','done'].includes(result.leadStatus))return show('lead-busy',result.leadStatus==='blocked'?'主担当が許可の確認で止まっています。先にその確認に答えてください':'主担当が動いているか状態を読めません。場所を開いて確かめてください');
 const message=resendable?`${time.format(new Date(view.attempt.at))} に送った文は主担当に届いています。答えはまだ記録されていません。続けて送れます。選択肢を選んで送ると、ボードから送れるのはそれが最後です`:'';
 return show('ready',local?.message??message,true);
}
export async function submitPaneSend({store,send,token,body}){
 if(['sending','cancelling','sent','unknown'].includes(store.get(token)?.phase))return;
 store.set(token,{phase:'sending',message:'打ち込んでいます…'});
 try{
  const response=await send(body),{status,body:data}=response;if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
  if(status===200&&(data.sent!==true||typeof data.moved!=='boolean'))throw Error();
  if(status===200)store.set(token,{phase:'sent',message:data.moved?'打ち込みました。主担当が動き出しました。答えの記録は主担当が行います':'打ち込みましたが、主担当が動き出したのを確かめられません。場所を開いて確かめてください'});
  else if(status===202&&data.queued===true)store.set(token,{phase:'queued',queueId:data.queueId,at:data.at});
  else if(status===409&&['already_sent','send_unknown'].includes(data.reason))store.set(token,{phase:data.reason==='already_sent'?'sent':'unknown',message:data.error});
  else if([400,403,404,409].includes(status)||[502,503].includes(status)&&data.sent===false)store.set(token,{phase:'failed',message:data.error??'打ち込めませんでした'});
  else store.set(token,{phase:'unknown',message:unknown});
 }catch{store.set(token,{phase:'unknown',message:unknown});}
}

export async function cancelPaneSend({store,send,token,body}){
 if(['sending','cancelling'].includes(store.get(token)?.phase))return;
 const previous=store.get(token);
 store.set(token,{phase:'cancelling'});
 let response;
 try{response=await send(body);}catch{/* The next board resolves a lost response. */}
 const {status,body:data}=response??{};
 if(status===200&&data?.cancelled===true)store.set(token,{phase:'idle',at:data.at,message:'予約を取り消しました'});
 else if(status===409&&data?.reason==='not_queued')store.set(token,{phase:'idle',message:data.error});
 else store.set(token,{...previous,phase:'queued',message:data?.error??'取り消せたか分かりません。もう一度押してください'});
}
