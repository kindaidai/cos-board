import {readRelays,createRelay} from '../io/relay.js';
import {relayRequest,hasRequestLanguage} from '../judge/relay-text.js';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {open,lstat,unlink,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {readSafe,listSafe} from '../io/read-sources.js';
import {askUsable} from '../parse/ask.js';
import {readAskRecords} from '../answer/store.js';
import {parseTaskState} from '../parse/task-state.js';
import {judgeWaitContact,waitContact} from '../judge/wait-contact.js';
import {currentRequest} from '../judge/current-request.js';
import {judgeWaitLease} from '../judge/wait-lease.js';
import {CHECK,RELAY,VALID_ID,VALID_ASK_NUMBER} from '../contract.js';

const result=(code,stderr='',stdout='')=>({code,stderr,stdout});
const root=()=>join(homedir(),'develop','.cos');
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const count=text=>(text.match(/\n/g)??[]).length;
const states=['working','need-user','need-external','done','note'];
export const reportUsage='usage: cos-report <ID> <依頼番号> <working|need-user|need-external|done|note> "<1 行>"\n       cos-report <ID> <依頼番号> relay <宛先[,宛先…]> "<1 行>"\n       cos-report show [<ID>]';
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
async function prepare({id,request,state,text},session,now,relay=false){
 if(typeof id!=='string'||!VALID_ID.test(id))return result(2,'ID は英数字と . _ - だけ、23 字までです');
 if(typeof request!=='string'||!VALID_ASK_NUMBER.test(request))return result(2,'依頼番号は 1 以上の整数です');
 if(!relay&&!states.includes(state))return result(2,'状態は working / need-user / need-external / done / note のどれかです');
 text=String(text??'').replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ').replace(/^ +| +$/g,'');
 if(!text||(relay&&!text.trim()))return result(2,'本文が空です');
 if([...text].length>RELAY.textChars)return result(2,`本文は 500 字までです（いま ${[...text].length} 字）`);
 const cosRoot=root(),dirs=['tasks',id],dir=join(cosRoot,...dirs),warnings=[];
 if((await listSafe(cosRoot,dirs)).kind!=='list')return result(3,`CoS の台帳に ${id} がありません（または通常のディレクトリではありません）`);
 const lead=await readSafe(cosRoot,dirs,'lead');
 if(lead.kind!=='text')return result(3,`${id} の主担当が登録されていません`);
 const leadSession=lead.text.split('\n')[0].replace(/\s/g,'');
 if(!session||!leadSession||session!==leadSession)return result(4,`このセッションは ${id} の主担当として登録されていません。報告できるのは主担当だけです（隣の担当は返事のファイルに書く）`);
 return {cosRoot,dirs,dir,warnings,id,request,text,now,session};
}

async function withLock({cosRoot,dirs,dir},write){
 const lockPath=join(dir,'.report.lock'),logPath=join(dir,'report.log');let lock;
 try{
  const directory=await lstat(dir);lock=await acquire(lockPath);
  const owned=await lock.stat(),currentDir=await lstat(dir),currentLock=await lstat(lockPath);
  if(!same(directory,currentDir)||!same(owned,currentLock)||(await listSafe(cosRoot,dirs)).kind!=='list')throw Error('保存先が検査中に差し替わりました');
  return await write(currentDir,logPath);
 }catch(error){return result(3,`書き込めませんでした: ${logPath}: ${error.message}`);}
 finally{if(lock){try{if(same(await lock.stat(),await lstat(lockPath)))await unlink(lockPath);}catch{}finally{await lock.close();}}}
}

async function taskIds(root,warnings){
 const active=await listSafe(root,['tasks']);
 if(active.kind!=='list')throw Error(active.reason??'tasks がありません');
 const archive=await listSafe(root,['archive','tasks']);
 if(archive.kind==='error')warnings.push('警告: archive/tasks を読めないため、現役のタスク ID だけで頼みを判定しました');
 return active.names.concat(archive.names??[]).filter(id=>VALID_ID.test(id));
}

async function recordRelay({cosRoot,id,request,text,session,now},fields){
 const {items}=await readRelays(cosRoot,{task:id});
 const existing=items.find(item=>item.kind===fields.kind&&item.text===text&&
  (fields.kind==='text'?item.seq===fields.seq:item.to.length===fields.to.length&&fields.to.every(to=>item.to.includes(to))));
 if(existing)return existing.number;
 const record={version:1,task:id,request:Number(request),text,session,at:now.toISOString(),...fields};
 return (await createRelay(cosRoot,record)).number;
}

export async function writeRelay({id,request,to,text},{session=process.env.CLAUDE_CODE_SESSION_ID,now=new Date()}={}){
 const context=await prepare({id,request,text},session,now,true);
 if(context.code)return context;
 const targets=[...new Set(String(to??'').split(','))];
 if(targets.length>RELAY.targets)return result(2,'宛先は 5 件までです');
 let active;
 for(const target of targets){
  if(!VALID_ID.test(target)||target===id)return result(2,'自分以外のタスク ID か cos を指定してください');
  if(target==='cos')continue;
  active??=await listSafe(context.cosRoot,['tasks']);
  if(active.kind!=='list')return result(3,active.reason??'tasks がありません');
  if(!active.names.includes(target)||(await listSafe(context.cosRoot,['tasks',target])).kind!=='list')
   return result(2,`宛先 ${target} のタスクがありません。CoS に任せるなら宛先を cos に`);
 }
 return withLock(context,async()=>{
  const number=await recordRelay(context,{kind:'relay',to:targets,hints:[],seq:null,state:null});
  return result(0,'',`中継を記録しました: ${id}/relay/${number} → ${targets.join(',')}\n`);
 });
}

/** Fixed HOME storage. Returns CLI exit code and already formatted output, without printing.
 * @param {import('../contract.js').ReportInput} input
 * @param {{session?:string,pane?:string,now?:Date}} options
 * @returns {Promise<import('../contract.js').ReportResult>}
 */
export async function writeReport({id,request,state,text},{session=process.env.CLAUDE_CODE_SESSION_ID,pane=process.env.HERDR_PANE_ID??'-',now=new Date()}={}){
 const context=await prepare({id,request,state,text},session,now);
 if(context.code)return context;
 const {cosRoot,dirs,dir,warnings}=context;
 text=context.text;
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
 const stateValue=source.kind==='text'?parseTaskState(source.text).value:null;
 if(stateValue){
  const current=currentRequest(stateValue);
  if(stateValue.structureTrusted&&stateValue.requestsTrusted&&current!==null&&current!==Number(request))warnings.push(`警告: 今の依頼は ${current} です（報告の依頼は ${request}）`);
 }
 return withLock(context,async(currentDir,logPath)=>{
  const previous=await readSafe(cosRoot,dirs,'report.log');
  if(!['missing','text'].includes(previous.kind))throw Error(`${logPath} が通常のファイルではありません`);
  const seq=count(previous.text??'')+1;
  if(!stateValue?.resident&&hasRequestLanguage(text)){
   const match=relayRequest(text,{self:id,ids:await taskIds(cosRoot,warnings),state});
   if(match){
    const number=await recordRelay(context,{kind:'text',to:[],hints:match.hints,seq,state});
    warnings.push(`知らせ: この報告は別のタスクか CoS への頼みに見えるので、CoS の確認待ちに入れました（${id}/relay/${number}）。出し直しは要りません。次からは cos-report ${id} ${request} relay <宛先のタスク ID か cos> "<頼むこと>" で出してください`);
   }
  }
  if(state==='need-external'&&!stateValue?.resident){
   const records=waitContact(text).asks.length?await readAskRecords(cosRoot,id):[];
   const contact=judgeWaitContact({text,records,now:Number(now),limit:Infinity});
   if(contact?.kind==='wait-unasked')warnings.push('警告: 人（〜さん）を待つ need-external ですが、Slack で頼んだ形跡が本文にありません。頼んだ発言の permalink を入れて報告し直してください（GitHub の review request だけでは足りません）。まだ頼んでいなければ、頼む文面を ask で出して need-user に。本人が「自分で伝える」か「まだ待つ」と答えた ask があれば、その ask/<連番>.md を書いてください。人を待っていないなら「人待ちなし」と書いてください');
   const lease=judgeWaitLease({text,at:Number(now),now:Number(now),maxMs:CHECK.waitLeaseMaxMs,graceMs:CHECK.waitLeaseGraceMs});
   const hours=CHECK.waitLeaseMaxMs/3600000;
   if(lease.state==='invalid'){
    warnings.push(`警告: 本文の「次に見る」を使えません（${lease.reason}）。この報告には印の猶予を使わず、従来の条件で検査します。使うなら「次に見る: YYYY-MM-DD HH:MM」を 1 つだけ、報告から ${hours} 時間以内の時刻で書いて報告し直してください`);
   }else if(lease.state==='none'&&/予約|待ち受け|見張り|閉じないで|閉じると|このセッションで/.test(text)){
    warnings.push(`知らせ: このセッションの中の予約や待ち受けで自分で見に戻るなら、本文に「次に見る: YYYY-MM-DD HH:MM」（報告から ${hours} 時間以内）を入れて報告し直すと、その時刻の ${CHECK.waitLeaseGraceMs/60000} 分後まで、待つだけのセッションの検査（wait-idle）に出ません。予約が無ければ書かないでください`);
   }
  }
  const file=await open(logPath,constants.O_WRONLY|constants.O_APPEND|constants.O_CREAT|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600);
  try{
   const info=await file.stat(),pathInfo=await lstat(logPath);
   if(!info.isFile()||!same(info,pathInfo)||!same(currentDir,await lstat(dir))||(await listSafe(cosRoot,dirs)).kind!=='list')throw Error('保存先が通常のファイルではありません');
   await file.writeFile(`${seq}\t${localTime(now)}\t${request}\t${state}\t${pane.replace(/[^A-Za-z0-9:_-]/g,'_')}\t${text}\n`);
  }finally{await file.close();}
  return result(0,warnings.join('\n'),`記録しました: ${id} 依頼 ${request} ${state}\n`);
 });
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
