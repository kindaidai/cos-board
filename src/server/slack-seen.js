import {VALID_SLACK_ID} from '../contract.js';import {readGuardedJson} from './answer.js';
export async function slackSeenRequest({req,res,access,permissions,answers,refresh,invalidate,send,now}){
  if(!answers?.enabled||!answers.slackSeen)return send(res,404,{error:'見つかりません'});
  const guarded=await readGuardedJson({req,res,access,allowed:permissions.write,answers,send});if(!guarded)return;const {input}=guarded;
  if(!input||Array.isArray(input)||typeof input.id!=='string'||!VALID_SLACK_ID.test(input.id)||typeof input.seen!=='boolean')return send(res,400,{error:'「見た」の形が不正です'});
  const board=await refresh();if(!board.slack?.ok||!board.slack.items.some(item=>item.id===input.id))return send(res,404,{error:'件が見つかりません'});
  try{await answers.slackSeen.set(input.id,input.seen,new Date(now()).toISOString());}catch{return send(res,500,{error:'保存できませんでした'});}
  invalidate();return send(res,204);
}
