import {timingSafeEqual} from 'node:crypto';
import {COS_TASK_ID,VALID_ID,LIMITS} from '../contract.js';
import {remoteForbidden} from './access.js';
import {checkPostHeaders,readJson} from './json.js';

export function tokenMatches(value, token) {
  if(typeof value!=='string'||typeof token!=='string'||!token)return false;
  const a=Buffer.from(value), b=Buffer.from(token);
  return a.length===b.length&&timingSafeEqual(a,b);
}
const publicAnswer=a=>({answerId:a.answerId,by:a.by,at:a.at,choice:a.choice,choiceText:a.choiceText,note:a.note,...(a.auto?{auto:a.auto}:{})});
const reply=(status,body)=>({status,body});
const already=(answer)=>reply(409,{code:'already_answered',error:'この問いは答え済みです',answer:publicAnswer(answer)});
const blocked=(reason,error)=>reply(409,{code:'not_answerable',reason,error});

export async function answerRequest(ctx) {
  const {req,res,access,permissions,answers,refresh,send}=ctx;
  const guarded=await readGuardedJson({req,res,access,allowed:permissions.write,answers,send});
  if(!guarded)return;
  const {input}=guarded;
  if(!input||Array.isArray(input)||typeof input.taskId!=='string'||!VALID_ID.test(input.taskId)||!Number.isInteger(input.ask)||input.ask<1||input.ask>9999||typeof input.openId!=='string'||!(input.choice===null||Number.isInteger(input.choice))||typeof input.note!=='string')return send(res,400,{error:'回答の形が不正です'});
  const {status,body}=await answerOne(ctx,await refresh(),input,false);
  return send(res,status,body);
}

function validItem(item){
  return item&&typeof item.taskId==='string'&&VALID_ID.test(item.taskId)&&Number.isInteger(item.ask)&&item.ask>=1&&item.ask<=9999&&
    typeof item.openId==='string'&&Number.isInteger(item.choice)&&(item.read===undefined||typeof item.read==='boolean')&&
    Object.keys(item).every(k=>['taskId','ask','openId','choice','read'].includes(k));
}

export async function answerBatchRequest(ctx){
  const {req,res,access,permissions,answers,refresh,send}=ctx;
  const guarded=await readGuardedJson({req,res,access,allowed:permissions.write,answers,send});
  if(!guarded)return;
  const items=guarded.input?.items;
  if(!Array.isArray(items)||Object.keys(guarded.input).length!==1||!items.length||items.length>LIMITS.batchAnswers||
    !items.every(validItem)||new Set(items.map(i=>i.taskId+':'+i.ask)).size!==items.length)
    return send(res,400,{error:'まとめて送る回答の形が不正です'});
  const board=await refresh(),results=[];
  for(const item of items){
    const result=access.via==='remote'&&!ctx.currentPermissions().write
      ?reply(403,remoteForbidden)
      :await answerOne(ctx,board,{...item,note:''},true);
    results.push({taskId:item.taskId,ask:item.ask,...result});
  }
  return send(res,200,{results});
}

async function answerOne({access,answers,invalidate,log,now},board,input,batch){
  const card=[...(board.drafts??[]),...board.columns.flatMap(c=>c.cards)].find(c=>c.kind==='task'&&c.id===input.taskId);
  const ask=(input.taskId===COS_TASK_ID?board.cosAsks?.asks:card?.asks)?.find(a=>a.number===input.ask);
  if(!ask)return reply(404,{error:'問いが見つかりません'});
  if(ask.answered&&ask.answer)return already(ask.answer);
  if(!ask.canAnswer)return blocked(ask.answerBlocked?.code??'not_answerable',ask.answerBlocked?.reason??'この問いには答えられません');
  if(ask.openId!==input.openId)return blocked('open_mismatch','問いが更新されました。開き直してください');
  if(batch){
    if(!ask.batch?.eligible)return blocked('not_batchable','この札はまとめて答えられません');
    if(input.choice!==ask.batch.choice)return blocked('not_recommended','推奨が変わりました');
    if(ask.batch.needsRead&&input.read!==true)return blocked('needs_read','本文を読んでください');
  }
  const target=input.taskId===COS_TASK_ID?board.cosAsks:card;
  const waiter=target?.waiter?.alive===false?'none':'alive';
  let result;
  try{result=await answers.submit({id:input.taskId,ask:input.ask,choice:input.choice,note:input.note,actor:{role:'board',session:null},expectOpenId:input.openId});}
  catch{return reply(500,{error:'保存先を確認してください'});}
  if(result.code==='ok'){
    invalidate();
    log(`${new Date(now()).toISOString()} answer ${input.taskId} ${input.ask} ${result.answer.answerId.slice(0,8)} board${batch?' batch':''}${access.via==='remote'?' via=remote':''}`);
    return reply(201,{answer:publicAnswer(result.answer),waiter});
  }
  if(result.code==='already')return already(result.answer);
  if(result.code==='invalid'){
    if(['pane_only','ask_changed','open_mismatch','not_open'].includes(result.reason))return blocked(result.reason,result.reason==='pane_only'?'本人が主担当の pane で直接答えます':'問いが更新されました。開き直してください');
    return reply(400,{error:result.reason});
  }
  return reply(500,{error:'保存先を確認してください'});
}

export async function readGuardedJson({req,res,access,allowed,answers,send,operate=false}) {
  if(!answers?.enabled)return send(res,404,{error:'見つかりません'});
  if(!checkPostHeaders({req,res,access,send}))return;
  if(!allowed)return send(res,403,access.via==='remote'?(operate?{...remoteForbidden,error:'スマホからの操作は有効になっていません'}:remoteForbidden):{error:'トークンが不正です'});
  return readJson({req,res,send,limit:16384});
}
