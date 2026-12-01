import {homedir} from 'node:os';
import {join} from 'node:path';
import {open,lstat,unlink,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {readSafe,listSafe} from '../io/read-sources.js';
import {askUsable} from '../parse/ask.js';
import {readAskRecords} from '../answer/store.js';
import {parseTaskState} from '../parse/task-state.js';
import {currentRequest} from '../judge/current-request.js';
import {VALID_ID,VALID_ASK_NUMBER} from '../contract.js';

const result=(code,stderr='',stdout='')=>({code,stderr,stdout});
const root=()=>join(homedir(),'develop','.cos');
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const count=text=>(text.match(/\n/g)??[]).length;
const states=['working','need-user','need-external','done','note'];
export const reportUsage='usage: cos-report <ID> <依頼番号> <working|need-user|need-external|done|note> "<1 行>"\n       cos-report show [<ID>]';
function localTime(date){
 const pad=n=>String(n).padStart(2,'0'),offset=-date.getTimezoneOffset();
 return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset>=0?'+':'-'}${pad(Math.floor(Math.abs(offset)/60))}${pad(Math.abs(offset)%60)}`;
}
const expired=info=>info.isFile()&&!info.isSymbolicLink()&&Date.now()-info.mtimeMs>30000;
async function discardStale(path,owner=null){
 try{
  const observed=await lstat(path);if(!expired(observed))return;
  if(owner&&!same(await owner.file.stat(),await lstat(owner.path)))return;
  const current=await lstat(path);
  if(same(observed,current)&&expired(current))await unlink(path);
 }catch(error){if(error.code!=='ENOENT')throw error;}
}
// 回収だけを直列化し、期限切れの観測後に置き換わった鍵や所有を失った guard では回収しない。
async function reclaim(path){
 const guardPath=path+'.reclaim';let guard;
 try{
  try{guard=await open(guardPath,'wx',0o600);}catch(error){
   if(error.code!=='EEXIST')throw error;
   await discardStale(guardPath);return;
  }
  await discardStale(path,{file:guard,path:guardPath});
 }finally{if(guard){try{if(same(await guard.stat(),await lstat(guardPath)))await unlink(guardPath);}catch(error){if(error.code!=='ENOENT')throw error;}finally{await guard.close();}}}
}
async function acquire(path){
 const until=performance.now()+3000;
 for(;;){
  try{return await open(path,'wx',0o600);}catch(error){if(error.code!=='EEXIST')throw error;}
  await reclaim(path);
  if(performance.now()>=until)throw Error('報告のロックを取得できません: '+path);
  await delay(20);
 }
}
/** Fixed HOME storage. Returns CLI exit code and already formatted output, without printing.
 * @param {import('../contract.js').ReportInput} input
 * @param {{session?:string,pane?:string,now?:Date}} options
 * @returns {Promise<import('../contract.js').ReportResult>}
 */
export async function writeReport({id,request,state,text},{session=process.env.CLAUDE_CODE_SESSION_ID,pane=process.env.HERDR_PANE_ID??'-',now=new Date()}={}){
 if(typeof id!=='string'||!VALID_ID.test(id))return result(2,'ID は英数字と . _ - だけ、23 字までです');
 if(typeof request!=='string'||!VALID_ASK_NUMBER.test(request))return result(2,'依頼番号は 1 以上の整数です');
 if(!states.includes(state))return result(2,'状態は working / need-user / need-external / done / note のどれかです');
 text=String(text??'').replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ').replace(/^ +| +$/g,'');
 if(!text)return result(2,'本文が空です');
 if([...text].length>500)return result(2,`本文は 500 字までです（いま ${[...text].length} 字）`);
 const cosRoot=root(),dirs=['tasks',id],dir=join(cosRoot,...dirs),warnings=[];
 if((await listSafe(cosRoot,dirs)).kind!=='list')return result(3,`CoS の台帳に ${id} がありません（または通常のディレクトリではありません）`);
 const lead=await readSafe(cosRoot,dirs,'lead');
 if(lead.kind!=='text')return result(3,`${id} の主担当が登録されていません`);
 const leadSession=lead.text.split('\n')[0].replace(/\s/g,'');
 if(!session||!leadSession||session!==leadSession)return result(4,`このセッションは ${id} の主担当として登録されていません。報告できるのは主担当だけです（隣の担当は返事のファイルに書く）`);
 if(state==='need-user'&&!/^ask\/[1-9][0-9]{0,3}\.md(?=$|[^A-Za-z0-9._/-])/.test(text))return result(2,`need-user は ask/<連番>.md で始めてください。先に tasks/${id}/ask/<連番>.md を書き、cos-answer open で公開してください`);
 if(state==='need-user'){
  const mentions=[...text.matchAll(/(?:^|[^A-Za-z0-9/._-])ask\//g)];
  const numbers=[];
  for(const match of mentions){
   const ref=/^([1-9][0-9]{0,3})\.md(?=$|[^A-Za-z0-9._/-])/.exec(text.slice(match.index+match[0].length));
   if(!ref)return result(2,'問いのファイルは ask/<連番>.md の形で書いてください（例: ask/1.md）');
   const source=await readSafe(cosRoot,[...dirs,'ask'],`${ref[1]}.md`);
   if(!askUsable(source))return result(2,`問いのファイルがありません（または空か通常のファイルではありません）: ask/${ref[1]}.md`);
   numbers.push(Number(ref[1]));
  }
  const records=await readAskRecords(cosRoot,id);
  for(const number of new Set(numbers))if(!records.some(r=>r.number===number&&r.open&&!r.error&&!r.ambiguous))warnings.push(`警告: ask/${number}.md は公開されていません。cos-answer open で公開してください`);
 }
 const source=await readSafe(cosRoot,dirs,'state.md');
 if(source.kind==='text'){
  const stateValue=parseTaskState(source.text).value,current=currentRequest(stateValue);
  if(stateValue.structureTrusted&&stateValue.requestsTrusted&&current!==null&&current!==Number(request))warnings.push(`警告: 今の依頼は ${current} です（報告の依頼は ${request}）`);
 }
 const lockPath=join(dir,'.report.lock'),logPath=join(dir,'report.log');let lock;
 try{
  const directory=await lstat(dir);lock=await acquire(lockPath);
  const owned=await lock.stat(),currentDir=await lstat(dir),currentLock=await lstat(lockPath);
  if(!same(directory,currentDir)||!same(owned,currentLock)||(await listSafe(cosRoot,dirs)).kind!=='list')throw Error('保存先が検査中に差し替わりました');
  const previous=await readSafe(cosRoot,dirs,'report.log');
  if(!['missing','text'].includes(previous.kind))throw Error(`${logPath} が通常のファイルではありません`);
  const file=await open(logPath,constants.O_WRONLY|constants.O_APPEND|constants.O_CREAT|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600);
  try{
   const info=await file.stat(),pathInfo=await lstat(logPath);
   if(!info.isFile()||!same(info,pathInfo)||!same(currentDir,await lstat(dir))||(await listSafe(cosRoot,dirs)).kind!=='list')throw Error('保存先が通常のファイルではありません');
   await file.writeFile(`${count(previous.text??'')+1}\t${localTime(now)}\t${request}\t${state}\t${pane.replace(/[^A-Za-z0-9:_-]/g,'_')}\t${text}\n`);
  }finally{await file.close();}
  return result(0,warnings.join('\n'),`記録しました: ${id} 依頼 ${request} ${state}\n`);
 }catch(error){return result(3,`書き込めませんでした: ${logPath}: ${error.message}`);}
 finally{if(lock){try{if(same(await lock.stat(),await lstat(lockPath)))await unlink(lockPath);}catch{}finally{await lock.close();}}}
}
/** @param {string|undefined} id @returns {Promise<import('../contract.js').ReportResult>} */
export async function showReports(id){
 if(id!==undefined&&!VALID_ID.test(id))return result(2,reportUsage);
 const cosRoot=root();let list=id===undefined?await listSafe(cosRoot,['tasks']):null;
 // 安全な一覧が失敗しても、名前だけを拾って各 ID の保存先エラーを表示する。本文は readSafe でのみ読む。
 if(list?.kind==='error'){try{list={kind:'list',names:await readdir(join(cosRoot,'tasks'))};}catch{return result(0,'','== tasks: 保存先が無いか、通常のディレクトリではありません\n');}}
 const ids=id===undefined?(list.kind==='list'?list.names.filter(n=>VALID_ID.test(n)).sort():[]):[id];
 if(id===undefined){for(let i=ids.length-1;i>=0;i--){try{const info=await lstat(join(cosRoot,'tasks',ids[i]));if(!info.isDirectory()&&!info.isSymbolicLink())ids.splice(i,1);}catch(error){if(error.code==='ENOENT')ids.splice(i,1);}}}
 if(!ids.length)return result(0,'','進行中のタスクはありません\n');
 const lines=[];
 for(const task of ids){
  if((await listSafe(cosRoot,['tasks',task])).kind!=='list'){lines.push(`== ${task}: 保存先が無いか、通常のディレクトリではありません`);continue;}
  const source=await readSafe(cosRoot,['tasks',task],'report.log');
  if(source.kind!=='text'){lines.push(`== ${task}（報告なし）`);continue;}
  const rows=source.text.split('\n').filter(Boolean);
  lines.push(`== ${task}（報告 ${count(source.text)} 件）`,`状態: ${rows.findLast(row=>row.split('\t')[3]!=='note')??''}`,`メモ: ${rows.findLast(row=>row.split('\t')[3]==='note')??''}`);
 }
 return result(0,'',lines.join('\n')+'\n');
}
