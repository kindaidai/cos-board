import {STATE,PHASE,COS_TASK_ID} from '../contract.js';
import {leadAgent} from '../judge/lead-agent.js';
export function answerability({enabled,row,state,lead,leadHerdr=null,herdr,ask}) {
  const no=(code,reason)=>({ok:false,code,reason});
  if(enabled!==true)return no('disabled','ボードからの回答はまだ有効になっていません');
  if([STATE.DRAFT,STATE.DONE].includes(row.ledgerStateRaw)||!state?.structureTrusted||state.phase===PHASE.CANCEL)return no('task_inactive','このタスクは回答を受け付けていません');
  if(!leadAgent({row,state,lead,leadHerdr,herdr}))return no('lead_missing','記録に一致する主担当が居ません');
  return questionAnswerability({ask,lead});
}

const no=(code,reason)=>({ok:false,code,reason});
function questionAnswerability({ask,lead,cos=false}) {
  if(ask.paneOnly)return no('pane_only','本人が主担当の pane で直接答えます');
  if(ask.protocol!==2)return no('not_open','主担当が問いを公開していません');
  if(ask.state==='error')return no('record_error',(cos?'CoS の確認の記録を読めません: ':'問いの記録を読めません: ')+ask.error);
  if(ask.open?.session!==lead)return no('open_stale',cos?'CoS の会話が新しくなりました。CoS が聞き直します':'問いを公開した主担当のセッションが変わりました');
  if(!cos&&ask.mixedProtocol)return no('mixed_protocol','依頼の形で届いた答えがあります。主担当の put を待っています');
  if(ask.rewritten)return no('ask_changed','公開後に問いが書き換えられました');
  if(ask.state!=='waiting')return no('already_answered','この問いは答え済みです');
  return {ok:true};
}

export function cosAnswerability({enabled,cos,lead,herdr,ask}) {
  if(enabled!==true)return no('disabled','ボードからの回答はまだ有効になっていません');
  const agents=herdr?.ok?herdr.agents.filter(a=>a.name===COS_TASK_ID):[];
  const agent=agents[0];
  if(!herdr?.ok||!lead||cos?.session!==lead||agents.length!==1||agent.pane_id!==cos?.pane||agent.agent!=='claude'||(agent.agent_session&&agent.agent_session!==lead))return no('lead_missing','CoS のセッションが見つかりません。CoS の画面で答えてください');
  return questionAnswerability({ask,lead,cos:true});
}
