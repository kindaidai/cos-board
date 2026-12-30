import {mediaFileRequest,mediaOpenRequest} from './media.js';
import {createMergePoller} from './merge-auto.js';
import {workRunRequest} from './work-run.js';
import {permissionSendRequest} from './permission-send.js';
import {slackSeenRequest} from './slack-seen.js';
import {paneSendRequest,paneSendCancelRequest,createPaneQueuePoller} from './pane-send.js';
import {answerRequest, tokenMatches} from './answer.js';
import { createServer } from 'node:http';
import { LIMITS, VALID_WORKSPACE, VALID_PANE, skillWarning } from '../contract.js';
import { parseHerdr } from '../parse/herdr.js';
import {stateDirectory} from '../io/token.js';
import {classifyRequest,capabilities,createAccessLogger,pairRequired,remoteForbidden} from './access.js';
import {createRemote} from './remote.js';
import {pairRequest} from './pair.js';
import {BoardResponse,clientError,sendBoardResponse} from './response.js';
import {createReopener} from './reopen.js';

export function createApp({media=null,mergeAutoEnabled=true,mergeAutoIntervalMs=15000,onMergeTargets,paneQueueIntervalMs=5000,readBoard, readTimeline, onBoard, herdr, terminal, assets = {}, now = Date.now, checkSkill, answers, remote=null, stateDir=stateDirectory(), cosRoot=process.cwd(), notificationWarning, notify='herdr', notifyPermission='on', ready = Promise.resolve(), log = console.log, reopen={}}) {
  const reopener=createReopener({directory:stateDir,answers,now,log,...reopen});
  const mobile=createRemote({remote,directory:stateDir,cosRoot,now,log});
  const logDenied=createAccessLogger({now,log});
  const sending=new Set(),running=new Set();
  const timelines=new WeakMap();
  function timelineFor(board,hours){
    let byHours=timelines.get(board);
    if(!byHours){
      byHours=new Map();
      timelines.set(board,byHours);
    }
    if(!byHours.has(hours)){
      const result=Promise.resolve(readTimeline({board,hours})).catch(error=>{
        byHours.delete(hours);
        throw error;
      });
      byHours.set(hours,result);
    }
    return byHours.get(hours);
  }
  let pending = null, refreshing = null, cached = null, completedAt = -Infinity, generation = 0;
  function board() {
    if (refreshing) return refreshing;
    if (pending) return pending;
    if (cached && now() - completedAt < 1000) return Promise.resolve(cached);
    pending = read();
    return pending;
  }
  function read() {
    const version=generation;
    pending=Promise.resolve().then(readBoard).then(value=>{if(version===generation){cached=value;completedAt=now();}return value;}).finally(()=>{pending=null;});
    return pending;
  }
  function refresh() {
    if(refreshing)return refreshing;
    const previous=pending;
    refreshing=Promise.resolve(previous).catch(()=>{}).then(()=>read()).finally(()=>{refreshing=null;});
    return refreshing;
  }
  const invalidate=()=>{generation++;cached=null;};
  const send = (res, status, body = '', type = 'application/json; charset=utf-8') => {
    res.writeHead(status, {'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"});
    res.end(typeof body === 'string'||Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const paneQueue=createPaneQueuePoller({answers,herdr,refresh,invalidate,now,log,sending,notify},paneQueueIntervalMs);
  ready.then(paneQueue.schedule);
  const mergeAuto=createMergePoller({enabled:mergeAutoEnabled,answers,board,refresh,onMergeTargets,invalidate,log,now},mergeAutoIntervalMs);
  ready.then(mergeAuto.schedule);
  const server = createServer({ServerResponse:BoardResponse},async (req, res) => {
    await ready;
    const port = server.address().port;
    await mobile.initialize(port);
    const access=classifyRequest({headers:req.headers,port,remote:mobile.config});
    if(!access){logDenied({headers:req.headers,port,remote:mobile.config});return send(res,403,{error:'Host が不正です'});}
    const permissions=capabilities({via:access.via,mode:mobile.config?.mode,answersEnabled:answers?.enabled,
      localToken:access.via==='local'&&tokenMatches(req.headers['x-cos-board-token'],answers?.token),
      registered:access.via==='remote'&&mobile.registry.matches(req.headers.cookie)});
    let path,searchParams;
    try { ({pathname:path,searchParams} = new URL(req.url, `http://${req.headers.host}`)); }
    catch { return send(res,400,{error:'URL が不正です'}); }
    try {
      if(req.method==='POST'&&path==='/api/reopen')return await reopener.request({req,res,access,port,send});
      if(access.via==='remote'&&!permissions.read&&path.startsWith('/api/')&&path!=='/api/pair')return send(res,401,pairRequired);
      if(req.method==='POST'&&['/api/pair','/api/pair-code','/api/pair-revoke'].includes(path))return await pairRequest({req,res,path,access,permissions,remote:mobile.config,registry:mobile.registry,codes:mobile.codes,send,log,now});
      if (req.method === 'GET' && path === '/api/board') {
        // ボードのキャッシュを汚さず、SKILLの更新はHTTP取得ごとに確認する。
        const [value, skill] = await Promise.all([board(), checkSkill?.()]);
        try { onBoard?.(value); } catch {}
        const messages=[skillWarning(skill),notificationWarning?.()].filter(Boolean);
        const response={...value,...(messages.length?{alerts:[...(value.alerts??[]),...messages.map(message=>({level:'warn',message}))]}:{}),settings:{answers:answers?.enabled?'on':'off',notify,notifyPermission,via:access.via},canWrite:permissions.write,canPaneSend:permissions.paneSend,canPermissionSend:permissions.permissionSend,canRunWork:permissions.runWork,canOperateMac:permissions.operateMac};
        return sendBoardResponse({req,res,access,value:response,send});
      }
      if(req.method==='GET'&&path==='/api/timeline'){
        if(!readTimeline)return send(res,404,{error:'見つかりません'});
        const values=searchParams.getAll('hours');
        const hours=values.length?Number(values[0]):LIMITS.timelineHoursDefault;
        if(values.length>1||(values.length&&!/^[1-9]\d?$/.test(values[0]))||hours>LIMITS.timelineHoursMax)
          return send(res,400,{error:'hours は 1〜72 の整数です'});
        const value=await board();
        const timeline=await timelineFor(value,hours);
        return sendBoardResponse({req,res,access,value:timeline,send});
      }
      if(req.method==='POST'&&path==='/api/media-open')return await mediaOpenRequest({req,res,access,permissions,media,send,log});
      if(req.method==='GET'&&path==='/api/media')return await mediaFileRequest({req,res,searchParams,permissions,media,send});
      if(req.method==='POST'&&path==='/api/slack-seen')return await slackSeenRequest({req,res,access,permissions,answers,refresh,invalidate,send,now});
      if(req.method==='POST'&&path==='/api/answer')return await answerRequest({req,res,access,permissions,answers,refresh,invalidate,send,log,now});
      if(req.method==='POST'&&path==='/api/work-run')return await workRunRequest({req,res,access,permissions,answers,herdr,refresh,invalidate,send,log,now,running});
      if(req.method==='POST'&&path==='/api/permission-send')return await permissionSendRequest({req,res,access,permissions,answers,herdr,refresh,invalidate,send,log,now,sending});
      if(req.method==='POST'&&path==='/api/pane-send')return await paneSendRequest({stopping:paneQueue.stopping,req,res,access,permissions,answers,herdr,refresh,invalidate,send,log,now,sending,schedule:paneQueue.schedule});
      if(req.method==='POST'&&path==='/api/pane-send-cancel')return await paneSendCancelRequest({stopping:paneQueue.stopping,req,res,access,permissions,answers,invalidate,send,log,now,sending});
      if (req.method === 'GET' && Object.hasOwn(assets,path)) return send(res,200,assets[path].body,assets[path].type);
      if(access.via==='remote'&&path.startsWith('/api/'))return send(res,403,remoteForbidden);
      if (req.method !== 'POST' || !['/api/focus','/api/close'].includes(path)) return send(res,404,{error:'見つかりません'});
      if (req.headers.origin && !access.origins.includes(req.headers.origin)) return send(res,403,{error:'Origin が不正です'});
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return send(res,400,{error:'application/json が必要です'});
      const chunks = []; let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 4096) return send(res,400,{error:'本文が大きすぎます'});
        chunks.push(chunk);
      }
      let input;
      try {input = JSON.parse(Buffer.concat(chunks).toString('utf8'));} catch {return send(res,400,{error:'JSON が不正です'});}
      if (typeof input?.workspaceId !== 'string' || !VALID_WORKSPACE.test(input.workspaceId)) return send(res,400,{error:'workspaceId が不正です'});
      const id = input.workspaceId;
      const hasPane = path === '/api/focus' && Object.hasOwn(input, 'paneId');
      if (hasPane && (typeof input.paneId !== 'string' || !VALID_PANE.test(input.paneId))) return send(res,400,{error:'paneId が不正です'});
      let result;
      if (path === '/api/focus') {
        // キャッシュではなく現在の一覧で、対象とその所属を確認する。
        const listed = await herdr.list(hasPane ? 'agent' : 'workspace');
        if (!listed.ok) return send(res,502,{error:listed.reason});
        const current = parseHerdr(listed.stdout,hasPane ? 'agents' : 'workspaces');
        if (current.errors.length) return send(res,502,{error:current.errors[0].message});
        if (hasPane) {
          if (!current.value.some(a=>a.pane_id === input.paneId && a.workspace_id === id)) return send(res,current.dropped?502:404,{error:current.dropped?'Herdr の一覧を一部読めません':'pane が見つかりません'});
          result = await herdr.focusPane(input.paneId);
        } else {
          if (!current.value.some(w=>w.workspace_id === id)) return send(res,current.dropped?502:404,{error:current.dropped?'Herdr の一覧を一部読めません':'workspace が見つかりません'});
          result = await herdr.focus(id);
        }
      } else {
        // キャッシュを使わず今のボードの canClose で判定し、完了したタスクの workspace だけを閉じる。
        const current = await readBoard();
        const closable = current.columns.flatMap(c => c.cards).some(c => c.kind === 'task' && c.canClose && c.workspace?.id === id);
        if (!closable) return send(res,409,{error:'閉じられるのは、完了したタスクの workspace だけです'});
        result = await herdr.close(id);
        cached = null;
      }
      const verb = path === '/api/focus' ? 'focus' : 'close';
      if (!result.ok) return send(res,502,{error:result.reason});
      try {
        if (JSON.parse(result.stdout)?.error) return send(res,502,{error:`Herdr の ${verb} が失敗しました`});
      } catch {return send(res,502,{error:'Herdr の応答を解釈できません'});}
      if (verb === 'focus' && terminal) {
        // Herdr の中では移れているので、アプリを前面に出せなくても成功として返す。
        const shown = await terminal.activate();
        if (!shown.ok) console.error(`ターミナルのアプリを前面に出せません: ${shown.reason}`);
      }
      return send(res,204);
    } catch (error) {
      console.error(error);
      return send(res,500,{error:'ボードの取得に失敗しました'});
    }
  });
  server.requestTimeout = 5000;
  server.on('clientError',clientError);
  server.on('close',()=>reopener.close());
  const close=server.close;
  server.paneQueueTick=paneQueue.tick;
  server.mergeAutoTick=mergeAuto.tick;
  server.close=function(...args){server.mergeAutoStopped=mergeAuto.stop();server.paneQueueStopped=paneQueue.stop();reopener.close();return close.apply(this,args);};
  server.board=board;
  server.initializeRemote=port=>mobile.initialize(port);
  return server;
}
