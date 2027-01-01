#!/usr/bin/env node
import {execFile} from 'node:child_process';
import {homedir} from 'node:os';
import {readMediaConfig,resolveMediaRoots,createMediaFiles} from '../src/io/media-files.js';
import {createWorkRunLedger} from '../src/io/work-run-ledger.js';
import {createPermissionSends} from '../src/answer/permission-send.js';
import {createCheckExtrasReader} from '../src/check/read-extras.js';
import {createNotified} from '../src/io/notified.js';
import {createSlackNames,readSlackNamesConfig} from '../src/io/slack-names.js';
import {createSlackSeen} from '../src/io/slack-seen.js';
import {reportPaneDrop} from '../src/server/pane-send.js';
import {createPaneSendQueue,paneQueueDirectory} from '../src/io/pane-send-queue.js';
import {createPaneSendLedger} from '../src/io/pane-send-ledger.js';
import {join} from 'node:path';
import {mergeTargetUrls} from '../src/judge/merge-auto.js';
import {readTicketConfig} from '../src/io/ticket-config.js';
import {readRemoteConfig} from '../src/io/remote-config.js';
import {createTurnWatch} from '../src/server/turn-watch.js';
import {createToken,stateDirectory} from '../src/io/token.js';
import {putAnswer} from '../src/answer/operations.js';
import { createRecordCache } from '../src/answer/store.js';
import { createScreenCache } from '../src/io/screen-cache.js';
import { createBlockedWatch } from '../src/io/blocked-watch.js';
import { parseOptions } from '../src/io/options.js';
import {createGh,resolveGh} from '../src/io/gh-cli.js';
import {createPrWatch} from '../src/io/pr-watch.js';
import { createHerdr } from '../src/io/herdr-cli.js';
import { createSlackFeedCache, readSources, readAssets } from '../src/io/read-sources.js';
import {buildTimeline,timelineTaskIds} from '../src/judge/timeline.js';
import { buildBoard } from '../src/judge/build-board.js';
import { createApp } from '../src/server/app.js';
import { createSkillMonitor } from '../src/io/skill-monitor.js';
import { resolveTerminalApp, createActivator } from '../src/io/terminal-app.js';

try {
  const options = parseOptions(process.argv.slice(2));
  const remote=await readRemoteConfig();
  const home=homedir();
  const config=await readSlackNamesConfig({home});
  if(config.reason)console.error(config.reason);
  const names=await createSlackNames({directory:stateDirectory(),config,log:console.error});
  const mediaConfig=await readMediaConfig({home});
  if(mediaConfig.reason)console.error(mediaConfig.reason);
  const roots=await resolveMediaRoots({cosRoot:options.cosRoot,configured:mediaConfig.roots,home,log:console.error});
  const media=createMediaFiles({roots,home,execFile});
  const ticketConfig=await readTicketConfig();
  if(ticketConfig.reason)console.error(ticketConfig.reason);
  if(ticketConfig.prReason)console.error(ticketConfig.prReason);
  const answers={permissionSends:createPermissionSends(),enabled:false,submit:args=>putAnswer({...args,cosRoot:options.cosRoot})};
  let initialized,watch=null;
  const ready=new Promise(resolve=>{initialized=resolve;});
  const blockedWatch = createBlockedWatch();
  const screenCache = createScreenCache();
  const recordCache = createRecordCache();
  const slackFeedCache=createSlackFeedCache();
  answers.slackSeen=await createSlackSeen({directory:stateDirectory(),log:console.error});
  const herdr = createHerdr({path:options.herdrPath});
  const ghPath=resolveGh({option:options.ghPath});
  const prWatch=ghPath?createPrWatch({gh:createGh({path:ghPath}),log:console.error}):null;
  const terminal = createActivator({bundleId:resolveTerminalApp({option:options.terminalApp})});
  const readExtras=createCheckExtrasReader({cosRoot:options.cosRoot,stateDir:stateDirectory(),slackHeartbeat:options.slackHeartbeat});
  const assets = await readAssets();
  const checkSkill = createSkillMonitor({path:options.skillPath});
  const timelineSources=new WeakMap();
  const readTimeline=({board,hours})=>buildTimeline({
    tasks:timelineSources.get(board)??null,ids:timelineTaskIds(board),now:new Date(board.generatedAt),hours,
  });
  const mergeAutoEnabled=options.mergeAuto!=='off';
  const server = createApp({media,mergeAutoEnabled,readTimeline,remote,stateDir:stateDirectory(),cosRoot:options.cosRoot,notificationWarning:()=>watch?.warning(),onMergeTargets:urls=>prWatch?.request(urls),
    onBoard:board=>prWatch?.request([...board.prStages.map(s=>s.url),...mergeTargetUrls(board)]),herdr, terminal, assets, checkSkill, answers, notify:options.notify, notifyPermission:options.notifyPermission, ready, readBoard:async () => {
    const [sources,extras]=await Promise.all([readSources({cosRoot:options.cosRoot,herdr,blockedWatch,screenCache,recordCache,slackFeedCache,workRuns:answers.workRuns}),readExtras().catch(error=>({error:{ok:false,reason:'追加の記録を読めません: '+error.message}}))]);
    const board=buildBoard(sources,new Date(),{
      slackNames:names.enabled?ids=>{names.request(ids);return names.lookup(ids);}:null,
      check:{extras},mergeAutoEnabled,answerEnabled:answers.enabled,slackSeen:answers.slackSeen?.entries()??null,paneSends:answers.paneSends?.entries()??null,paneQueue:answers.paneQueue?.entries()??null,permissionSends:answers.permissionSends.entries(),ticketBaseUrl:ticketConfig.base,prRepos:ticketConfig.prRepos,prStatuses:prWatch?.snapshot()??null});
    timelineSources.set(board,sources.tasks);
    return board;
  }});
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(options.port,'127.0.0.1',resolve);
  });
  // ポートを確保できた起動だけがトークンを更新する。初期化前のHTTPは待たせる。
  await server.initializeRemote(server.address().port);
  if(options.answers==='on'||remote){
    const created=await createToken(stateDirectory(),{port:server.address().port});
    Object.assign(answers,created,{enabled:options.answers==='on'&&created.enabled});
  }
  if(answers.enabled)answers.paneSends=await createPaneSendLedger({directory:join(stateDirectory(),'pane-sends'),log:console.error});
  const reportDrop=(entry,code)=>reportPaneDrop({notify:options.notify,herdr,log:console.error},entry,code);
  async function openQueue(){
    answers.retryPaneQueue=null;
    return createPaneSendQueue({
      directory:paneQueueDirectory(stateDirectory(),options),log:console.error,ledger:answers.paneSends,
      onBusy:()=>{answers.retryPaneQueue=openQueue;},
      onSentMismatch:entry=>reportDrop(entry,'sent_mismatch'),
      onUnknown:entry=>reportDrop(entry,'send_unknown'),
      onExpired:entry=>reportDrop(entry,'expired'),
    });
  }
  if(answers.paneSends)answers.paneQueue=await openQueue();
  if(answers.enabled)answers.workRuns=await createWorkRunLedger({directory:join(stateDirectory(),'work-runs'),log:console.error});
  if(answers.reason)console.error(answers.reason);
  initialized();
  console.log(`http://127.0.0.1:${server.address().port}`);
  console.log(terminal.bundleId ? `移ったあとに前面に出すアプリ: ${terminal.bundleId}` : '移ったあとにアプリを前面に出しません');
  const notified=options.notify==='none'?null:await createNotified({directory:stateDirectory(),port:server.address().port});
  watch=options.notify==='none'?null:createTurnWatch({notified,getBoard:server.board,notify:args=>herdr.notify(args),permission:options.notifyPermission==='on',sound:options.notify==='herdr-silent'?'none':'request'});
  watch?.start();
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
    watch?.stop();server.close();
    // 残った通信の終わりを待つと、再起動した次のサーバーが予約の所有者になれない
    await Promise.all([server.paneQueueStopped,server.mergeAutoStopped]);
    await answers.paneQueue?.close().catch(()=>console.error('予約の所有者を解除できません'));
  });
} catch (error) {
  console.error(error.code==='EADDRINUSE'?'ポートは使用中です。--port で変更してください。':error.message); process.exitCode = 1;
}
