import {judgeSlackOpen,routedSlackIds} from '../judge/slack-open.js';
import {requestSections} from '../parse/brief.js';
import {DELIVERY,CHECK,CHECK_KINDS,COS_TASK_ID,VALID_WORKSPACE,REPORT} from '../contract.js';
import {lateReport,referencedAsks,liveUserReport} from '../judge/current-request.js';
import {judgeWaitContact} from '../judge/wait-contact.js';
import {judgeWaitLease} from '../judge/wait-lease.js';
import {judgeWaitPeer} from '../judge/wait-peer.js';
import {askState} from '../answer/state.js';
import {reportKey} from '../watch/items.js';
export const cleanCheck=value=>String(value??'').replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ');
export const checkError=reason=>({kind:'check-error',id:'-',message:cleanCheck(reason)});

/** 同じ材料から毎回数え直す。問い・記録・本文・Slack・「見た」は tasks / cosRecords / slack に保持する。
 * @param {import('../contract.js').CheckInput} input
 * @returns {import('../contract.js').CheckRow[]}
 */
export function runChecks({now,limits={},prFacts,ledger,herdr,tasks=[],cosRecords=[],cosBrokenAsks=[],slack=null,extras}) {
 const threshold={...CHECK,...limits},result=[],age=at=>Number(now)-Date.parse(at);
 const add=(kind,id,message)=>result.push({kind,id,message});
 for(const [name,value] of Object.entries(extras??{}))if(name!=='inbox'&&name!=='relays'&&value?.ok===false)result.push(checkError(`${name}: ${value.reason}`));
 const missing=['watch','events','slackWatch','lastCheck','archive'].filter(name=>extras?.[name]==null);
 if(missing.length)return [...result,checkError('追加の記録が欠けています: '+missing.join('、'))];
 const {watch,events,slackWatch,lastCheck,archive,inbox,relays}=extras;
 if(watch.ok&&events.ok) {
  const last=Math.max(Date.parse(watch.startedAt)||0,Date.parse(events.latestEmittedAt)||0,...events.batches.map(b=>Date.parse(b.emittedAt)));
  if(watch.pid===null?events.used:!watch.alive&&Number(now)-last>threshold.watchDeadMs)add('watch-dead','-','見張りが停止しています。cos-events を走らせ直してください');
 }
 if(slackWatch.ok&&slackWatch.enabled&&(slackWatch.at===null||age(slackWatch.at)>threshold.slackWatchStaleMs))add('slack-watch-stale','-','Slack の監視の記録が古いかありません。監視を動かし直してください');
 if(lastCheck.ok&&lastCheck.at!==null&&age(lastCheck.at)>threshold.checkGapMs)add('check-gap','-','前回の検査から '+Math.floor(age(lastCheck.at)/60000)+' 分空いています');
 if(!ledger.value||ledger.errors.length)add('unreadable','ledger','台帳を信頼して読めません');
 if(!herdr.ok||herdr.warnings?.length||herdr.workspacesPartial||herdr.agentsPartial)add('unreadable','herdr','Herdr の一覧を信頼して読めません');
 for(const task of tasks)if(!task.draft&&(!task.stateTrusted||!task.reportsReadable))add('unreadable',task.id,'state.md または report.log を信頼して読めません');
 const ids=new Set((ledger.value?.rows??[]).map(row=>row.id)),pendingIds=new Set([...ids,COS_TASK_ID,'-']);
 if(events.ok)for(const batch of events.batches)if(age(batch.emittedAt)>threshold.batchPendingMs&&batch.keys.some(key=>!events.seen.has(key)&&pendingIds.has(key.split(':')[1])))add('batch-pending',batch.id,'出力から '+Math.floor(age(batch.emittedAt)/60000)+' 分、未確認の控えがあります');
 if(archive.ok)for(const id of [...ids])if(archive.ids.includes(id))add('id-reused',id,'archive/tasks にも同じ ID があります');
 for(const task of tasks){
  if(task.done && task.workspacePresent===true){
   if(task.reopenedRequest!=null){
    add('done-reopened',task.id,`台帳は完了ですが、片付けの依頼のあとに依頼 ${task.reopenedRequest} が出ていて、片付けの done まで終わっていません。台帳を作業中に戻してください`);
   }else{
    const r=lateReport(task);
    if(r)add('done-reopened',task.id,`台帳は完了ですが、そのあとに依頼 ${r.request} の ${r.state} の報告があります。台帳を作業中に戻してください`);
   }
  }
  const latest=liveUserReport(task);
  if(latest){
   const refs=referencedAsks(latest),missing=refs.filter(number=>task.askFiles!==undefined?!task.askFiles.some(file=>file.number===number&&file.readable):!(task.asks??[]).some(ask=>ask.number===number&&!ask.error));
   if(!refs.length||missing.length)add('need-user-no-ask',task.id,refs.length?`報告が指す ${[...new Set(missing)].map(n=>'ask/'+n).join('、')} が無いか読めません`:'need-user の報告が問いを指していません');
  }
  const pending=unsentMessage(task,age,threshold.requestUnsentMs);
  if(pending)add('request-unsent',task.id,pending);
  const report=task.currentReport;
  for(const [kind,rule,state,ms,message] of [
   ['cleanup-unsent','10g',REPORT.DONE,threshold.cleanupUnsentMs,'片付けの依頼が未送信です'],
   ['ledger-not-done','10d',REPORT.DONE,threshold.ledgerNotDoneMs,'片付け完了後も台帳が完了になっていません'],
   ['stalled','14',REPORT.WORKING,threshold.stalledMs,'pane が止まったまま working の報告が古くなっています'],
  ])if(task.rule===rule&&report?.state===state&&age(report.at)>ms)add(kind,task.id,`依頼 ${report.request} の報告から ${Math.floor(age(report.at)/60000)} 分、${message}`);
  if(prFacts && task.rule==='10c' && !task.cancel && report?.state===REPORT.EXTERNAL){
   const lease=judgeWaitLease({text:report.text,at:report.at,now:Number(now),
    maxMs:threshold.waitLeaseMaxMs,graceMs:threshold.waitLeaseGraceMs,
    samePane:task.leadPane!=null&&report.pane===task.leadPane});
   if(lease.state==='lapsed'){
    const minutes=Math.floor((Number(now)-lease.until)/60000);
    add('wait-idle',task.id,`依頼 ${report.request} の報告の「次に見る」（${lease.label}）から ${minutes} 分、新しい報告がありません。予約が消えていないかを主担当に確かめます`);
   }else if(lease.state!=='active' && age(report.at)>threshold.waitIdleMs){
    const facts=task.prUrls.map(url=>prFacts.get(url));
    if(!facts.some(fact=>fact?.state==='open' && fact.mine)){
     const action=task.unresolvedPr || facts.includes(undefined)
      ? 'PR の状態を読めないものがあるので、open の自分の PR が無いことを確かめてから閉じます'
      : '閉じる前の片付けがまだなら送り、済んでいれば残りを台帳に控えて閉じます';
     const suffix=lease.state==='invalid'?`（本文の「次に見る」は使っていません: ${lease.reason}）`:'';
     add('wait-idle',task.id,`依頼 ${report.request} の報告から ${Math.floor(age(report.at)/60000)} 分、待つだけになっています。${action}${suffix}`);
    }
   }
  }
  if(task.rule==='10c'&&!task.cancel&&!task.resident&&report?.state===REPORT.EXTERNAL){
   const contact=judgeWaitContact({text:report.text,records:task.records,now:Number(now),limit:threshold.waitOverdueMs});
   if(contact?.kind==='wait-unasked')add(contact.kind,task.id,`依頼 ${report.request} の need-external が人を待っていますが、Slack で頼んだ形跡（permalink）が本文にありません`);
   if(contact?.kind==='wait-overdue')add(contact.kind,task.id,`依頼 ${report.request} の人待ちは、最後に頼んでから ${contact.hours} 時間、催促がありません`);
   const peer=judgeWaitPeer({report,self:task.id,tasks,archive,now:Number(now),limit:threshold.waitPeerMs});
   if(peer)add('wait-peer',task.id,peerMessage(report.request,peer));
  }
  if(!task.draft&&VALID_WORKSPACE.test(task.workspace??'')&&herdr.ok&&!herdr.workspacesPartial&&task.workspacePresent===false)add('workspace-missing',task.id,'記録された workspace が Herdr にありません');
  if(task.leadMissing && !task.cancel && herdr.ok && !herdr.workspacesPartial && !herdr.agentsPartial && task.workspacePresent===true){
   add('lead-missing',task.id,'主担当が Herdr に居ません（workspace は残っています）。立て直すかを確かめてください');
  }
 }
 if(inbox&&(!inbox.ok||inbox.unreadable))add('unreadable','inbox','受け箱の一覧または写しを読めません');
 if(inbox?.ok)for(const {key,kind,title,name} of inbox.items){
  add('inbox-pending',key,`${kind} 「${title}」が受け箱にあります（${name}）。cos-inbox done で印を付けるまで出ます`);
 }
 if(relays&&!relays.ok)add('unreadable','relay','中継の置き場を読めません');
 if(relays?.ok){
  const {unreadable,items}=relays;
  if(unreadable.length)add('unreadable','relay','中継の記録を読めません: '+cleanCheck(unreadable[0])+(unreadable.length>1?`（ほか ${unreadable.length-1} 件）`:''));
  for(const item of items){
   const elapsed=age(item.at);
   if(elapsed>threshold.relayOpenMs)add('relay-open',`${item.task}/relay/${item.number}`,relayMessage(item,elapsed,ids.has(item.task)));
  }
 }
 const ackRecords=new Map(tasks.map(task=>[task.id,task.records??[]]));
 if(!ackRecords.has(COS_TASK_ID))ackRecords.set(COS_TASK_ID,cosRecords);
 for(const [id,records] of ackRecords)for(const record of records)if(askState(record)==='acked'&&age(record.ack.at)>threshold.ackNotAppliedMs)add('ack-not-applied',id,`ask/${record.number} の受領から ${Math.floor(age(record.ack.at)/60000)} 分、答えが適用されていません`);
 if(slack?.source?.kind==='error'||slack?.source?.errors?.length||slack?.source?.fileProblems?.length)result.push(checkError('Slack の記録を信頼して読めません'));
 const quiet=new Set(),triage=extras.slackTriage;
 const unreadable=archive.slackUnreadable;
 if(unreadable?.length)add('unreadable','archive','片付いたタスクを読めません: '+cleanCheck(unreadable[0])+(unreadable.length>1?`（ほか ${unreadable.length-1} 件）`:''));
 if(triage?.ok&&triage.since!==null&&archive.ok&&slack?.source?.kind==='list'){
  const routed=new Set([...(archive.slackIds??[]),...tasks.flatMap(routedSlackIds)]),brokenAsks=new Set(cosBrokenAsks);
  const inFeed=new Set(),cosByNumber=new Map(cosRecords.map(r=>[r.number,r]));
  function inspect(item){
   const result=judgeSlackOpen({item,now:Number(now),limits:threshold,triage,routed,cosByNumber,brokenAsks});
   if(result.message)add('slack-open',item.id,result.message);
   if(result.quiet)quiet.add(item.id);
  }
  function inspectRecord(record){
   inspect({...record,postedAt:Date.parse(record.postedAt),lastAt:Date.parse(record.postedUntil??record.postedAt),inFeed:inFeed.has(record.id)});
  }
  for(const record of slack.source.records){inFeed.add(record.id);inspectRecord(record);}
  for(const [id,mark] of triage.marks)if(mark.kind==='ask'&&!inFeed.has(id)){
   const history=extras.slackHistory?.records?.get(id);
   if(history){inspectRecord(history);continue;}
   const postedAt=Number(id.split(':')[1])*1000;
   inspect({id,url:mark.url,needs:null,replied:false,reacted:false,postedAt,lastAt:postedAt,inFeed:false});
  }
 }
 for(const record of slack?.source?.kind==='list'?slack.source.records:[]){
  const elapsed=age(record.postedUntil??record.postedAt);
  if(!['me','group'].includes(record.needs)||record.replied||record.reacted||quiet.has(record.id)||slack.seen.has(record.id)||elapsed<0||elapsed>threshold.slackWindowMs)continue;
  const ts=/\d+\.\d+$/.exec(record.id)?.[0],tokens=[ts,ts?.replace('.',''),record.url].filter(Boolean);
  const mentions=text=>tokens.some(token=>text?.includes(token));
  const reports=tasks.flatMap(task=>(task.reports??[]).filter(report=>[REPORT.USER,REPORT.EXTERNAL,REPORT.DONE].includes(report.state)&&mentions(report.text)).map(report=>({id:task.id,report})));
  if(!reports.length){
   if(age(record.postedAt)>threshold.slackUnreportedMs)add('slack-unreported',record.id,`投稿から ${Math.floor(age(record.postedAt)/60000)} 分、状態報告にありません ${record.url}`);
  }else if(events.ok&&!reports.some(({id,report})=>events.seen.has(reportKey(id,report)))){
   const elapsed=Number(now)-Math.max(...reports.map(({report})=>Date.parse(report.at)));
   if(elapsed>threshold.batchPendingMs)add('slack-unreported',record.id,`報告から ${Math.floor(elapsed/60000)} 分、CoS が未確認です ${record.url}`);
  }
  if(age(record.postedAt)>threshold.slackUnroutedMs)for(const id of new Set(record.related??[])){
   if(!ids.has(id))continue;
   const task=tasks.find(task=>task.id===id);
   if(![task?.reportText,task?.stateText,task?.briefText,...(task?.reports??[]).map(report=>report.text)].some(mentions))add('slack-unrouted',id,`関係する Slack の投稿から ${Math.floor(age(record.postedAt)/60000)} 分、依頼・報告にありません ${record.url}`);
  }
 }
 return result.sort((a,b)=>CHECK_KINDS.indexOf(a.kind)-CHECK_KINDS.indexOf(b.kind)||a.id.localeCompare(b.id,'en'));
}

function peerMessage(request,{peers,hours}){
 const priority={done:0,archived:1,active:2};
 const {id,cause}=peers.toSorted((a,b)=>priority[a.cause]-priority[b.cause]||a.id.localeCompare(b.id,'en'))[0];
 const suffix=peers.length>1?`（ほか ${peers.length-1} 件）`:'';
 const prefix=`依頼 ${request} の need-external`;
 if(cause==='done')return prefix+` が待つ担当 ${id} が、報告のあとに done を書いています`+suffix;
 if(cause==='archived')return prefix+` が待つ担当 ${id} は、報告のあとに片付けられています`+suffix;
 return prefix+` から ${hours} 時間、待つ担当 ${id} に新しい報告があります`+suffix;
}

function unsentMessage(task,age,limit){
 if(task.draft||!task.briefText||!task.requests?.length)return null;
 const pending=task.requests.filter(r=>[DELIVERY.UNSENT,DELIVERY.SENDING].includes(r.delivery));
 if(!pending.length)return null;
 const sections=requestSections(task.briefText);
 for(const {number,delivery} of pending.sort((a,b)=>a.number-b.number)){
  const matches=sections.filter(s=>s.number===number);
  // 依頼表に行を足してから依頼書を書くまでの間は知らせない。
  if(!matches.length)continue;
  if(matches.length>1||!matches[0].at){
   const reason=matches.length>1?'見出しが複数あります':'見出しの時刻を読めません';
   return `依頼 ${number} は${delivery}ですが、brief.md の${reason}。見出しを直してください`;
  }
  const elapsed=age(matches[0].at);
  if(elapsed<=limit)continue;
  const prefix=`依頼 ${number} が ${Math.floor(elapsed/60000)} 分、`;
  if(delivery===DELIVERY.UNSENT)return prefix+'未送信のままです。主担当が空いたら送り、要らなければ送達を取り消しにしてください';
  if(task.reports?.some(r=>r.request===number&&r.state!==REPORT.NOTE))return prefix+'送信中のままですが、受領の報告があります。送達を送信済みに直してください';
  return prefix+'送信中のままです。主担当の画面で届いたかを確かめ、届いていなければ送り直してください';
 }
 return null;
}

function relayMessage(item,elapsed,inLedger){
 const explicit=item.kind==='relay';
 const subject=explicit?`中継の頼み（宛先 ${item.to.join('、')}）`:`頼みに見える報告（通し番号 ${item.seq}）`;
 const drop=explicit?'渡さないなら':'頼みでなければ';
 return `${subject}から ${Math.floor(elapsed/60000)} 分、閉じていません。cos-relay list ${item.task} で読み、渡したら cos-relay done、${drop} cos-relay drop`+
  (inLedger?'':'（送り元は台帳にありません）');
}
