import {hasAwsLogin,isPhoneAwsLogin} from './work-run.js';
import {randomUUID,createHash} from 'node:crypto';
import {unlink,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {ANSWER,validAuto,VALID_ID,VALID_ASK_NUMBER} from '../contract.js';
import {readSafe,listSafe} from '../io/read-sources.js';
import {parseCosSession} from '../parse/cos-state.js';
import {parseTaskState} from '../parse/task-state.js';
import {parseReportLog} from '../parse/report-log.js';
import {legacyAnswers} from '../judge/task-asks.js';
import {parseAskContract,selfTellProblem,subjectProblem} from './ask-contract.js';
import {createOnce,checkWritable,readAskRecords,ambiguousNumber} from './store.js';
import {askState} from './state.js';
export const hashAsk=text=>createHash('sha256').update(text).digest('hex');
export const cleanNote=text=>{
  const value=[...text.replace(/\r\n/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ').trim()].slice(0,ANSWER.limits.note).join('');
  return /^[\s\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\p{Default_Ignorable_Code_Point}]*$/u.test(value)?'':value;
};
const invalid=reason=>({code:'invalid',reason});
const when=now=>new Date(now??Date.now()).toISOString();
export async function identifyActor(cosRoot,id,session,{fs}={}) {
  if(!session)return {role:null,session:null};
  const lead=VALID_ID.test(id??'') ? await readSafe(cosRoot,['tasks',id],'lead',{fs}) : null;
  if(lead?.kind==='text'&&lead.text.split(/\r?\n/)[0].trim()===session)return {role:'lead',session};
  const cos=await readSafe(cosRoot,[],'cos.state',{fs});
  return {role:cos.kind==='text'&&parseCosSession(cos.text)===session?'cos':null,session};
}
// 主担当を兼ねていても CoS として扱う（identifyActor は主担当を先に返す）。
export async function isCosSession(cosRoot,session) {
  if(!session)return false;
  const source=await readSafe(cosRoot,[],'cos.state');
  return source.kind==='text'&&parseCosSession(source.text)===session;
}
async function authorized(args,roles) {
  if(!roles.includes(args.actor?.role))return false;
  if(args.actor.role==='board')return true;
  const actor=await identifyActor(args.cosRoot,args.id,args.actor.session);
  // 同じセッションが両方の役割を持つ場合も、明示された役割を検査する。
  if(args.actor.role==='cos')return isCosSession(args.cosRoot,args.actor.session);
  return actor.role===args.actor.role;
}
async function perform(args,roles,fn,{number=true}={}) {
  if(!VALID_ID.test(args.id??'')||(number&&!VALID_ASK_NUMBER.test(String(args.ask))))return invalid('ID または問いの番号が不正です');
  try {
    const directory=await checkWritable(args.cosRoot,args.id);
    if(!await authorized(args,roles))return {code:'forbidden',reason:'呼び出し元に権限がありません'};
    return await fn(directory);
  }catch(error){return {code:'storage',reason:String(error.message).replace(/[\r\n]/g,' ')};}
}
const base=(args,kind,openId)=>({version:1,kind,task:args.id,ask:Number(args.ask),openId,session:args.actor.session??null,at:when(args.now)});
async function recordFor(args){return (await readAskRecords(args.cosRoot,args.id)).find(r=>r.number===Number(args.ask));}
async function save(args,dir,kind,value) {
  const {created,stopped}=await createOnce(dir,`${args.ask}.${kind}.json`,value,value.auto?args.stopping:undefined);
  if(stopped)return invalid('stopping');
  const record=await recordFor(args);
  if(record?.error)return invalid(record.error);
  return {code:created?'ok':'already',[kind]:record?.[kind],record};
}
export async function openAsk(args) {
  return perform(args,['lead'],async dir=>{
    const list=await listSafe(args.cosRoot,['tasks',args.id,'ask']);
    if(list.kind!=='list')return invalid('問いの一覧が読めません');
    if(ambiguousNumber(list.names,Number(args.ask)))return invalid('名前があいまいです');
    const old=await recordFor(args);if(old)return old.error?invalid(old.error):{code:'already',open:old.open,record:old,warnings:[]};
    const [brief,state,report]=await Promise.all(['brief.md','state.md','report.log'].map(n=>readSafe(args.cosRoot,['tasks',args.id],n)));
    const parsedState=state.kind==='text'?parseTaskState(state.text).value:null;
    const reports=report.kind==='text'?parseReportLog(report.text).value:[];
    const legacy=legacyAnswers(brief,parsedState,reports);
    if(legacy.has(Number(args.ask)))return invalid('旧経路で答え済みです');
    const source=await readSafe(args.cosRoot,['tasks',args.id,'ask'],`${args.ask}.md`,{maxBytes:ANSWER.limits.bytes});
    if(source.kind!=='text')return invalid(source.reason??'問いがありません');
    const parsed=parseAskContract(source.text);if(!parsed.ok)return invalid(parsed.reason);
    const problem=selfTellProblem(parsed.value)??subjectProblem(source.text);if(problem)return invalid(problem);
    const request=args.request??parsed.value.request;if(request!==null&&(!Number.isSafeInteger(request)||request<0))return invalid('依頼番号が不正です');
    const result=await save(args,dir,'open',{...base(args,'open',randomUUID()),...parsed.value,request,askSha256:hashAsk(source.text)});
    const warn=result.code==='ok'&&source.text.split(/\r?\n/).some(line=>hasAwsLogin(line)&&!isPhoneAwsLogin(line));
    return {...result,warnings:warn?[`警告: ask/${args.ask}.md の aws sso login に --use-device-code --no-browser が付いていません。付けるとスマホのボードから承認できます`]:[]};
  });
}
export async function putAnswer(args) {
  return perform(args,['lead','cos','board'],async dir=>{
    const record=await recordFor(args);if(!record)return invalid('not_open');if(record.error||record.ambiguous)return invalid(record.error??'名前があいまいです');
    const source=await readSafe(args.cosRoot,['tasks',args.id,'ask'],`${args.ask}.md`,{maxBytes:ANSWER.limits.bytes});
    if(source.kind!=='text'||hashAsk(source.text)!==record.open.askSha256)return invalid('ask_changed');
    if(args.expectOpenId!==undefined&&args.expectOpenId!==record.open.openId)return invalid('open_mismatch');
    if(record.open.paneOnly&&args.actor.role!=='lead')return invalid('pane_only');
    const choice=args.choice??null;const option=record.open.options.find(o=>o.id===choice);
    if(args.auto!==undefined&&(record.open.form!=='work'||!validAuto({auto:args.auto,by:args.actor.role,choice})))return invalid('自動の答えが不正です');
    if(choice!==null&&!option)return invalid('選択肢の範囲外です');
    if(args.note!==undefined&&typeof args.note!=='string')return invalid('補足は文字列が必要です');
    const note=cleanNote(args.note??'');
    if(record.open.form==='work'){
      if(choice===null)return invalid('作業には「済んだ」か「できない」を選んでください');
      if(choice===2&&!note)return invalid('できない理由を補足に書いてください');
    }
    if(choice===null&&!note)return invalid('選択肢または補足が必要です');
    if(args.auto&&args.stopping?.())return invalid('stopping');
    return save(args,dir,'answer',{...base(args,'answer',record.open.openId),answerId:randomUUID(),by:args.actor.role==='lead'?'pane':args.actor.role,...(args.auto?{auto:args.auto}:{}),choice,choiceText:option?.text??'',note,withdrawn:false});
  });
}
async function advance(args,kind,extra={}) {
  return perform(args,['lead'],async dir=>{
    const record=await recordFor(args);
    if(!record?.answer||record.error||record.ambiguous)return invalid(record?.error??'答えの記録がありません');
    if(kind==='applied'&&!record.ack)return invalid('先に受領してください');
    const result=await save(args,dir,kind,{...base(args,kind,record.open.openId),answerId:record.answer.answerId,...extra});
    return {...result,answer:record.answer,ack:result.record?.ack??record.ack,applied:result.record?.applied??record.applied};
  });
}
export const ackAnswer=args=>advance(args,'ack');
export const markApplied=args=>advance(args,'applied',{abandoned:false,reason:''});
export function abandonAnswer(args) {
  const reason=typeof args.reason==='string'?cleanNote(args.reason):'';
  return reason?advance(args,'applied',{abandoned:true,reason}):Promise.resolve(invalid('打ち切りの理由が必要です'));
}
export async function withdrawAsk(args) {
  const reason=typeof args.reason==='string'?cleanNote(args.reason):'';if(!reason)return invalid('取り下げの理由が必要です');
  const result=await perform(args,['lead'],async dir=>{
    const record=await recordFor(args);if(!record||record.error||record.ambiguous)return invalid(record?.error??'not_open');
    return save(args,dir,'answer',{...base(args,'answer',record.open.openId),answerId:randomUUID(),by:'lead',choice:null,choiceText:'',note:reason,withdrawn:true});
  });
  if(result.code==='ok'){const ack=await ackAnswer(args);if(ack.code!=='ok'&&ack.code!=='already')return ack;const applied=await markApplied(args);if(applied.code!=='ok'&&applied.code!=='already')return applied;}
  return result;
}
export async function pending(cosRoot,id) {
  const list=id?{kind:'list',names:[id]}:await listSafe(cosRoot,['tasks'],{throwIOErrors:true});
  if(list.kind!=='list'){if(list.kind==='missing')return [];throw new Error(list.reason);}
  const out=[];
  for(const task of list.names.filter(n=>VALID_ID.test(n)))for(const record of await readAskRecords(cosRoot,task,{throwIOErrors:true}))if(['waiting','answered','acked','error'].includes(askState(record)))out.push({task,...record,state:askState(record)});
  return out;
}
export async function cleanup(args) {
  return perform(args,['cos'],async dir=>{
    if((await readAskRecords(args.cosRoot,args.id,{throwIOErrors:true})).some(r=>['answered','acked','error'].includes(askState(r))))return invalid('未受領・適用未完了・エラーの問いが残っています');
    const list=await listSafe(args.cosRoot,['tasks',args.id,'ask'],{throwIOErrors:true});if(list.kind!=='list')throw new Error(list.reason??'問いの一覧がありません');
    for(const name of list.names){if(name!=='wait.json'&&!/^\.tmp-/.test(name))continue;const path=join(dir,name),info=await lstat(path);if(name==='wait.json'||Number(args.now??Date.now())-info.mtimeMs>3600000)await unlink(path);}
    return {code:'ok'};
  },{number:false});
}
