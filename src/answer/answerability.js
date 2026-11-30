import {STATE,PHASE} from '../contract.js';
import {leadAgent} from '../judge/lead-agent.js';
import {heartbeatAlive} from './state.js';
export function answerability({enabled,row,state,lead,herdr,ask,heartbeat,deliveryInProgress=false,now}) {
  const no=(code,reason)=>({ok:false,code,reason});
  if(enabled!==true)return no('disabled','ボードからの回答はまだ有効になっていません');
  if([STATE.DRAFT,STATE.DONE].includes(row.ledgerStateRaw)||!state?.structureTrusted||state.phase===PHASE.CANCEL)return no('task_inactive','このタスクは回答を受け付けていません');
  if(!leadAgent({row,state,lead,herdr}))return no('lead_missing','記録に一致する主担当が居ません');
  if(ask.protocol!==2)return no('not_open','主担当が問いを公開していません');
  if(ask.state==='error')return no('record_error','問いの記録を読めません: '+ask.error);
  if(ask.open?.session!==lead)return no('open_stale','問いを公開した主担当のセッションが変わりました');
  if(ask.mixedProtocol)return no('mixed_protocol','依頼の形で届いた答えがあります。主担当の put を待っています');
  if(ask.rewritten)return no('ask_changed','公開後に問いが書き換えられました');
  if(ask.state!=='waiting')return no('already_answered','この問いは答え済みです');
  if(!heartbeatAlive(heartbeat,lead,Number(now))&&!deliveryInProgress)return no('no_waiter','主担当が待ち受けていません。CoS の画面で答えてください');
  return {ok:true};
}
