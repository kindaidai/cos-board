import {timingSafeEqual} from 'node:crypto';
import {COS_TASK_ID,VALID_ID} from '../contract.js';
import {remoteForbidden} from './access.js';
import {checkPostHeaders,readJson} from './json.js';

export function tokenMatches(value, token) {
  if(typeof value!=='string'||typeof token!=='string'||!token)return false;
  const a=Buffer.from(value), b=Buffer.from(token);
  return a.length===b.length&&timingSafeEqual(a,b);
}
const publicAnswer=a=>({answerId:a.answerId,by:a.by,at:a.at,choice:a.choice,choiceText:a.choiceText,note:a.note,...(a.auto?{auto:a.auto}:{})});
const already=(send,res,answer)=>send(res,409,{code:'already_answered',error:'この問いは答え済みです',answer:publicAnswer(answer)});
const blocked=(send,res,reason,error)=>send(res,409,{code:'not_answerable',reason,error});

export async function answerRequest({req,res,access,permissions,answers,refresh,invalidate,send,log,now}) {
  const guarded=await readGuardedJson({req,res,access,allowed:permissions.write,answers,send});
  if(!guarded)return;
  const {input}=guarded;
  if(!input||Array.isArray(input)||typeof input.taskId!=='string'||!VALID_ID.test(input.taskId)||!Number.isInteger(input.ask)||input.ask<1||input.ask>9999||typeof input.openId!=='string'||!(input.choice===null||Number.isInteger(input.choice))||typeof input.note!=='string')return send(res,400,{error:'回答の形が不正です'});
  const board=await refresh();
  const card=[...(board.drafts??[]),...board.columns.flatMap(c=>c.cards)].find(c=>c.kind==='task'&&c.id===input.taskId);
  const ask=(input.taskId===COS_TASK_ID?board.cosAsks?.asks:card?.asks)?.find(a=>a.number===input.ask);
  if(!ask)return send(res,404,{error:'問いが見つかりません'});
  if(ask.answered&&ask.answer)return already(send,res,ask.answer);
  if(!ask.canAnswer)return blocked(send,res,ask.answerBlocked?.code??'not_answerable',ask.answerBlocked?.reason??'この問いには答えられません');
  if(ask.openId!==input.openId)return blocked(send,res,'open_mismatch','問いが更新されました。開き直してください');
  const target=input.taskId===COS_TASK_ID?board.cosAsks:card;
  const waiter=target?.waiter?.alive===false?'none':'alive';
  let result;
  try{result=await answers.submit({id:input.taskId,ask:input.ask,choice:input.choice,note:input.note,actor:{role:'board',session:null},expectOpenId:input.openId});}
  catch{return send(res,500,{error:'保存先を確認してください'});}
  if(result.code==='ok'){
    invalidate();
    log(`${new Date(now()).toISOString()} answer ${input.taskId} ${input.ask} ${result.answer.answerId.slice(0,8)} board${access.via==='remote'?' via=remote':''}`);
    return send(res,201,{answer:publicAnswer(result.answer),waiter});
  }
  if(result.code==='already')return already(send,res,result.answer);
  if(result.code==='invalid'){
    if(['pane_only','ask_changed','open_mismatch','not_open'].includes(result.reason))return blocked(send,res,result.reason,result.reason==='pane_only'?'本人が主担当の pane で直接答えます':'問いが更新されました。開き直してください');
    return send(res,400,{error:result.reason});
  }
  return send(res,500,{error:'保存先を確認してください'});
}

export async function readGuardedJson({req,res,access,allowed,answers,send,operate=false}) {
  if(!answers?.enabled)return send(res,404,{error:'見つかりません'});
  if(!checkPostHeaders({req,res,access,send}))return;
  if(!allowed)return send(res,403,access.via==='remote'?(operate?{...remoteForbidden,error:'スマホからの操作は有効になっていません'}:remoteForbidden):{error:'トークンが不正です'});
  return readJson({req,res,send,limit:16384});
}
