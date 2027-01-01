import {parseTaskState} from '../parse/task-state.js';
import {parseReportLog} from '../parse/report-log.js';
import {referencedAsks,liveUserReport,currentRequest} from '../judge/current-request.js';
import {parseSlackFeed} from '../parse/slack-feed.js';
import { createHash } from 'node:crypto';
import { readAskRecords, readHeartbeat } from '../answer/store.js';
import { askState } from '../answer/state.js';
import { lstat } from 'node:fs/promises';
import { asyncFs } from './fs-backend.js';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { parseCosState } from '../parse/cos-state.js';
import { parseLedger } from '../parse/ledger.js';
import { parseHerdr } from '../parse/herdr.js';
import { COS_TASK_ID, STATE, REPORT, VALID_ID, VALID_ASK_NUMBER, VALID_ASK_FILE, VALID_PANE, LIMITS } from '../contract.js';

const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;
const failure = error => error.code === 'ENOENT' ? {kind:'missing'} : {kind:'error',reason:String(error.message).replace(/[\r\n]+/g,' ')};
async function checkDirectories(root, directories, fs) {
  let directory = resolve(root);
  const checked = [];
  for (const part of ['', ...directories]) {
    directory = resolve(directory, part || '.');
    const info = await fs.lstat(directory);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(directory+': 通常のディレクトリではありません');
    checked.push({path:directory,info});
  }
  return {directory,checked};
}
async function recheck(checked, fs) {
  for (const item of checked) {
    const info = await fs.lstat(item.path);
    if (info.isSymbolicLink() || !info.isDirectory() || !sameFile(info,item.info)) throw new Error(item.path+': 検査中にディレクトリが差し替わりました');
  }
}
export async function listSafe(root, directories, {fs = asyncFs, throwIOErrors = false} = {}) {
  try {
    const {directory,checked} = await checkDirectories(root,directories, fs);
    const names = await fs.readdir(directory);
    await recheck(checked, fs);
    return {kind:'list',names};
  } catch(error) {
    if(throwIOErrors && error.code && error.code!=='ENOENT')throw error;
    return failure(error);
  }
}
export async function readSafe(root, directories, filename, {fs = asyncFs, maxBytes = Infinity, throwIOErrors = false, raw = false} = {}) {
  try {
    const {directory,checked:checkedDirectories} = await checkDirectories(root,directories, fs);
    const path = resolve(directory, filename);
    const info = await fs.lstat(path);
    if (info.isSymbolicLink() || !info.isFile()) return {kind:'error',reason:`${path}: 通常のファイルではありません`};
    // 最終要素のsymlink・FIFOを防ぎ、親が途中で差し替わった場合も内容を読む前に拒否する。
    const file = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = await file.stat();
      if (!opened.isFile() || !sameFile(opened, info)) return {kind:'error',reason:`${path}: 検査中にファイルが差し替わりました`};
      await recheck(checkedDirectories, fs);
      const current = await fs.lstat(path);
      if (current.isSymbolicLink() || !current.isFile() || !sameFile(current, opened)) return {kind:'error',reason:`${path}: 検査中にファイルが差し替わりました`};
      if (opened.size > maxBytes) return {kind:'error',reason:path+': 大きすぎて読めません'};
      // サイズ検査後に伸びるファイルでも、上限を超えた本文は読み込まない。
      let text;
      if (Number.isFinite(maxBytes)) {
        const buffer = Buffer.alloc(maxBytes);
        let total=0;
        while (total < maxBytes) {
          const {bytesRead}=await file.read(buffer,total,maxBytes-total,null);
          if (!bytesRead) break;
          total+=bytesRead;
        }
        const extra=Buffer.alloc(1);
        if ((await file.read(extra,0,1,null)).bytesRead) return {kind:'error',reason:path+': 大きすぎて読めません'};
        const bytes=buffer.subarray(0,total);
        if(raw)return {kind:'bytes',bytes};
        text=bytes.toString('utf8');
      } else if(raw)return {kind:'bytes',bytes:await file.readFile()};
      else text=await file.readFile('utf8');
      return {kind:'text',text,mtime:opened.mtime.toISOString()};
    } finally { await file.close(); }
  } catch (error) {
    if(throwIOErrors && error.code && error.code!=='ENOENT')throw error;
    return error.code === 'ENOENT' ? {kind:'missing'} : {kind:'error',reason:String(error.message).replace(/[\r\n]+/g, ' ')};
  }
}

// 台帳のタスクと CoS の確認で同じ安全な読み取りを使う。
export async function readQuestions(cosRoot,id,{recordCache}={}) {
  const directory=['tasks',id];
  const [records,heartbeat,list] = await Promise.all([readAskRecords(cosRoot,id,{cache:recordCache}),readHeartbeat(cosRoot,id),listSafe(cosRoot,[...directory,'ask'])]);
  let asks = list;
  if (list.kind === 'list') {
    const names=list.names.filter(name=>VALID_ASK_FILE.test(name)).sort((a,b)=>Number.parseInt(b)-Number.parseInt(a) || a.localeCompare(b));
    const selected=new Set(names.slice(0,LIMITS.askFiles));
    for(const record of records)if(['waiting','answered','acked','error'].includes(askState(record)))selected.add(`${record.number}.md`);
    const opened=new Set(records.map(r=>r.number));
    const files=await Promise.all([...selected].map(async name=>{
      const source=await readSafe(cosRoot,[...directory,'ask'],name,{maxBytes:LIMITS.askBytes});
      return {name,source,...(source.kind==='text'&&opened.has(Number.parseInt(name)) ? {sha256:createHash('sha256').update(source.text).digest('hex')} : {})};
    }));
    asks={kind:'list',files,omitted:names.filter(n=>!selected.has(n)).length};
  }
  return {asks,records,heartbeat};
}

export async function readSources({cosRoot, herdr, blockedWatch, screenCache, recordCache, slackFeedCache, workRuns, now = new Date()}) {
  const commands = Promise.all([herdr.list('workspace'), herdr.list('agent')]);
  const [ledger, cosState] = await Promise.all([readSafe(cosRoot, [], 'ledger.md'), readSafe(cosRoot, [], 'cos.state')]);
  const rows = ledger.kind === 'text' ? parseLedger(ledger.text).value?.rows ?? [] : [];
  const tasks = Object.create(null);
  await Promise.all(rows.map(async row => {
    if (!VALID_ID.test(row.id)) return;
    const directory = ['tasks', row.id];
    const [state, report, lead, leadHerdr] = await Promise.all(['state.md','report.log','lead','lead.herdr'].map(name => readSafe(cosRoot, directory, name)));
    const brief = await readSafe(cosRoot,directory,'brief.md',{maxBytes:LIMITS.briefBytes});
    const {asks,records,heartbeat} = await readQuestions(cosRoot,row.id,{recordCache});
    const latestReport=report.kind==='text'?parseReportLog(report.text).value.findLast(r=>r.state!==REPORT.NOTE):null;
    const latest=liveUserReport({draft:row.ledgerStateRaw===STATE.DRAFT,done:row.ledgerStateRaw===STATE.DONE,latestReport,currentRequest:currentRequest(state.kind==='text'?parseTaskState(state.text).value:null)});
    // 表示で省いた参照先だけを追加で読む。カードの問い一覧や既存の判定材料は増やさない。
    const checkAsks=await Promise.all([...new Set(referencedAsks(latest))].filter(number=>VALID_ASK_NUMBER.test(String(number))).map(async number=>{
      const name=`${number}.md`,selected=asks?.kind==='list'?asks.files.find(file=>Number.parseInt(file.name)===number):null;
      return selected??{name,source:await readSafe(cosRoot,[...directory,'ask'],name,{maxBytes:LIMITS.askBytes})};
    }));
    tasks[row.id] = {state, report, lead, leadHerdr, brief, asks, records, heartbeat, checkAsks};
  }));
  const cos = {...await readQuestions(cosRoot,COS_TASK_ID,{recordCache}),lead:await readSafe(cosRoot,['tasks',COS_TASK_ID],'lead')};
  const [workspaces, agents] = await commands;
  const blocked = agents.ok ? parseHerdr(agents.stdout,'agents').value.filter(a=>a.agent_status==='blocked') : [];
  screenCache?.retain(blocked);
  const prompts=Object.create(null), permissionScreens=Object.create(null);
  const targetWorkspaces=new Set(rows.filter(row=>row.workspace&&row.ledgerStateRaw!==STATE.DRAFT).map(row=>row.workspace));
  const cosPane=cosState.kind==='text' ? parseCosState(cosState.text).value : null;
  const fullScreen=a=>targetWorkspaces.has(a.workspace_id)||a.pane_id===cosPane;
  let reads=0;
  await Promise.all([...blocked].sort((a,b)=>Number(fullScreen(b))-Number(fullScreen(a))).map(async a=>{
    if (Object.hasOwn(prompts,a.pane_id)) return;
    prompts[a.pane_id]={ok:false,reason:'画面未読'};
    if (!VALID_PANE.test(a.pane_id)) prompts[a.pane_id]={ok:false,reason:'pane ID が不正です'};
    else {
      const lines=fullScreen(a) ? 200 : LIMITS.promptLines;
      const cached = screenCache?.get(a.pane_id, a.state_change_seq, +now, lines);
      if (cached) prompts[a.pane_id] = cached;
      else if (reads >= LIMITS.promptReads) prompts[a.pane_id]={ok:false,reason:'画面の読み取り上限を超えました'};
      else {
        reads++;
        const result = await herdr.read(a.pane_id,{lines});
        prompts[a.pane_id] = result;
        screenCache?.set(a.pane_id, a.state_change_seq, result, +now, lines);
      }
    }
    if(fullScreen(a)) {
      permissionScreens[a.pane_id]={...prompts[a.pane_id],seq:a.state_change_seq??null};
      // 既存の短い表示には、従来どおり画面末尾だけを渡す。
      if(prompts[a.pane_id].ok)prompts[a.pane_id]={...prompts[a.pane_id],stdout:prompts[a.pane_id].stdout.split('\n').slice(-LIMITS.promptLines).join('\n')};
    }
  }));
  const blockedSince=blockedWatch?.observe(blocked,+now) ?? Object.create(null);
  let runs=null;try{runs=workRuns?await workRuns.read({herdr,at:+now}):null;}catch{/* Unsafe records disable running. */}
  return {workRuns:runs,slackFeed:await readSlackFeed(cosRoot,{cache:slackFeedCache}), ledger, cosState, cos, tasks, workspaces, agents, prompts, permissionScreens, blockedSince, home:homedir()};
}

export async function readAssets() {
  const root = fileURLToPath(new URL('../../public/', import.meta.url));
  const assets = {};
  for (const [path, name, type] of [
    ['/choice-layout.js','choice-layout.js','text/javascript'],
    ['/media-paths.js','media-paths.js','text/javascript'],
    ['/slack-mentions.js','slack-mentions.js','text/javascript'],
    ['/media-links.js','media-links.js','text/javascript'],
    ['/sessions','sessions.html','text/html'],
    ['/sessions.js','sessions.js','text/javascript'],
    ['/timeline-view.js','timeline-view.js','text/javascript'],
    ['/session-view.js','session-view.js','text/javascript'],
    ['/sessions.css','sessions.css','text/css'],
    ['/work-run.js','work-run.js','text/javascript'], ['/work-run-form.js','work-run-form.js','text/javascript'], ['/permission-send.js','permission-send.js','text/javascript'], ['/pair.js','pair.js','text/javascript'], ['/slack-intake-view.js','slack-intake-view.js','text/javascript'], ['/slack-view.js','slack-view.js','text/javascript'], ['/pr-view.js','pr-view.js','text/javascript'], ['/summary-lines.js','summary-lines.js','text/javascript'], ['/permission-view.js','permission-view.js','text/javascript'], ['/overflow.js','overflow.js','text/javascript'], ['/markdown.js','markdown.js','text/javascript'], ['/reading.js','reading.js','text/javascript'], ['/question-body.js','question-body.js','text/javascript'], ['/', 'index.html','text/html'], ['/board.js','board.js','text/javascript'], ['/card-view.js','card-view.js','text/javascript'], ['/poller.js','poller.js','text/javascript'], ['/focus.js','focus.js','text/javascript'], ['/pane-view.js','pane-view.js','text/javascript'], ['/turn-view.js','turn-view.js','text/javascript'], ['/close.js','close.js','text/javascript'], ['/token.js','token.js','text/javascript'], ['/answer.js','answer.js','text/javascript'], ['/pane-send-text.js','pane-send-text.js','text/javascript'], ['/pane-send.js','pane-send.js','text/javascript'], ['/pane-send-form.js','pane-send-form.js','text/javascript'], ['/answer-form.js','answer-form.js','text/javascript'], ['/board.css','board.css','text/css']]) {
    const source = await readSafe(root, [], name);
    if (source.kind !== 'text') throw new Error(`画面を読めません: ${name}`);
    assets[path] = {body:source.text, type:`${type}; charset=utf-8`};
  }
  return assets;
}

export const createSlackFeedCache=()=>({key:null,value:null});
export async function readSlackFeed(cosRoot,{cache}={}){
  const dirs=['slack','feed'],list=await listSafe(cosRoot,dirs);if(list.kind!=='list')return list;
  const names=list.names.filter(name=>/^\d{4}-\d\d-\d\d\.jsonl$/.test(name)).sort().slice(-LIMITS.slackFeedFiles);
  const signatures=await Promise.all(names.map(async name=>{try{const s=await lstat(resolve(cosRoot,...dirs,name),{bigint:true});return [name,String(s.dev),String(s.ino),String(s.mtimeNs),String(s.size)];}catch{return [name,null];}}));
  const key=JSON.stringify(signatures);if(cache?.key===key&&cache.value)return cache.value;
  const files=[],fileProblems=[];
  for(const name of names){const source=await readSafe(cosRoot,dirs,name,{maxBytes:LIMITS.slackFeedBytes});if(source.kind==='text')files.push({name,text:source.text});else fileProblems.push({file:name,reason:source.kind==='missing'?'ファイルがありません':source.reason.replace(/^\/.*?: /,'')});}
  const parsed=parseSlackFeed(files),value={kind:'list',records:parsed.value,errors:parsed.errors,fileProblems,newest:names.at(-1)??null};
  if(cache){cache.key=key;cache.value=value;}return value;
}
