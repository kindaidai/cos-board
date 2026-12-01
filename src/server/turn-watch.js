import {createHash} from 'node:crypto';
import {COS_TASK_ID} from '../contract.js';

const kinds={ask:'質問に答える',permission:'許可の確認',merge:'PR をマージ',manual:'手作業'};
const japanTime=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hour12:false});
const deliveryWarning='答えが届いていない可能性';

// 本文をログの鍵に含めず、用件の変更だけを見分ける。
function turnKey(turn) {
  if(turn.kind==='permission')return turn.key+'|'+(turn.permissionSeq??turn.since);
  const since=['report','ledger'].includes(turn.sinceSource)?turn.since:null;
  const version=turn.kind==='ask'?[turn.openId??turn.since??null]:[since,turn.summary];
  return turn.key+'|'+createHash('sha256').update(JSON.stringify(version)).digest('hex');
}

// 現在のボードだけから通知候補を作る。permission の既読保持は監視側で行う。
function targets(board,permission) {
  const result=new Map();
  for(const row of board.checks??[])if(['watch-dead','slack-watch-stale','check-gap'].includes(row.kind)){
    const key='alive:'+row.kind;result.set(key,{key,title:'見張り',needsCheck:row.message,permission:false});
  }
  for(const turn of board.turns??[]) {
    const isPermission=turn.kind==='permission';
    if(isPermission&&(!permission||!board.herdr.ok))continue;
    if(turn.direct&&!(isPermission&&turn.paneId===board.cos?.paneId))continue;
    const key=turnKey(turn);
    result.set(key,{key,permission:isPermission,title:turn.title,turn});
  }
  const addCheck=(id,title,needsCheck,working)=>{
    if(!working&&needsCheck?.startsWith(deliveryWarning)) {
      const key=`check:${id}:${needsCheck}`;
      result.set(key,{key,title,needsCheck,permission:false});
    }
  };
  for(const card of [...(board.drafts??[]),...(board.columns??[]).flatMap(c=>c.cards)])if(card.kind==='task')addCheck(card.id,card.title,card.needsCheck,card.leadWorking);
  addCheck(COS_TASK_ID,'CoS の確認',board.cosAsks?.needsCheck,board.cos?.status==='working');
  return result;
}
function message(pending,first,sound) {
  const output={sound:pending.every(item=>item.permission)?'none':sound};
  if(pending.length>1)return {...output,title:`あなたの番が ${pending.length} 件${first?'あります':'増えました'}`,body:pending.slice(0,3).map(item=>item.title).join('、')};
  const item=pending[0];
  if(item.needsCheck)return {...output,title:'要確認: '+item.title,body:item.needsCheck};
  const turn=item.turn;
  return {...output,title:'あなたの番: '+item.title,body:[turn.label?`【${turn.label}】`:null,turn.kind==='ask'&&turn.form==='work'?'あなたの作業':kinds[turn.kind],turn.deadline?'期限 '+japanTime.format(new Date(turn.deadline)):null,turn.summary].filter(Boolean).join(' ')};
}

export function createTurnWatch({getBoard,notify,permission=true,sound='request',intervalMs=1000,clock=globalThis,log=console.log,notified=null}) {
  const seen=new Map([...(notified?.entries()??[])].filter(([key])=>!key.startsWith('alive:')).map(([key,at])=>[key,{at,permission:key.startsWith('pane:'),missingSince:null}]));
  let persistence=notified;
  let active=false,ended=false,timer=null,inFlight=null,first=true,failures=0,groupFailures=0,failureGroup=null,retryAt=0,lastError=null,interrupted=false,unobserved=false;
  const now=()=>typeof clock.now==='function'?clock.now():Date.now();
  const error=reason=>{
    const text=String(reason?.message??reason).replace(/[\r\n]+/g,' ');
    if(text!==lastError){console.error(text);lastError=text;}
  };
  const persist=async()=>{if(!persistence)return;try{await persistence.save(new Map([...seen].filter(([key,entry])=>!key.startsWith('alive:')&&!entry.giveupReason).map(([key,entry])=>[key,entry.at])));}catch{persistence=null;try{log('通知済みの記録を使えません。メモリだけで通知します');}catch{}}};
  async function tick() {
    try {
      const board=await getBoard();
      if(!active)return;
      const ledgerFailed=board.ledger?.ok===false;
      const initial=first;if(!ledgerFailed)first=false;
      const current=targets(board,permission);
      if(ledgerFailed)for(const key of current.keys())if(!key.startsWith('alive:'))current.delete(key);
      const permissionUnknown=!board.herdr.ok||board.herdr.agentsPartial||board.herdr.workspacesPartial;
      let dirty=false;
      for(const [key,entry] of seen) {
        if(ledgerFailed&&!key.startsWith('alive:'))continue;
        // 読めない時間を、30秒連続の欠落の証拠にはしない。
        if(unobserved||(interrupted&&!key.startsWith('alive:'))||current.has(key)||(entry.permission&&permissionUnknown))entry.missingSince=null;
        if(current.has(key)||(entry.permission&&permissionUnknown))continue;
        if(entry.missingSince===null)entry.missingSince=now();
        else if(now()-entry.missingSince>=30000){seen.delete(key);dirty=true;}
      }
      interrupted=ledgerFailed;unobserved=false;
      if(dirty)await persist();
      const pending=[...current.values()].filter(item=>!seen.has(item.key));
      if(!pending.length||now()<retryAt)return;
      let result;
      try {result=await notify(message(pending,initial,sound));}
      catch(cause){result={ok:false,reason:cause};}
      if(!active)return;
      const group=JSON.stringify(pending.map(item=>item.key).sort());
      const remember=(giveupReason=null)=>{for(const item of pending)seen.set(item.key,{at:new Date(now()).toISOString(),permission:item.permission,missingSince:null,giveupReason});};
      let status=result.ok?'ok':'fail';
      if(result.ok) {
        remember();await persist();
        failures=0;groupFailures=0;failureGroup=null;retryAt=0;lastError=null;
      } else {
        failures++;groupFailures=group===failureGroup?groupFailures+1:1;failureGroup=group;
        error(result.reason);
        if(groupFailures>=5) {
          remember(String(result.reason?.message??result.reason??'通知失敗').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').trim()||'通知失敗');status='giveup';failures=0;groupFailures=0;failureGroup=null;retryAt=0;
        } else retryAt=now()+Math.min(60000,1000*2**Math.min(failures-1,6));
      }
      log(`${new Date(now()).toISOString()} notify ${pending.length} ${pending[0].key} ${status}`);
    } catch(cause){if(active){interrupted=true;unobserved=true;error(cause);}}
    finally {if(active)timer=clock.setTimeout(()=>{inFlight=tick();return inFlight;},intervalMs);}
  }
  return {
    warning(){const failed=[...seen.values()].filter(entry=>entry.giveupReason);return failed.length?`あなたの番の通知を出せませんでした（${failed.length} 件）: ${failed[0].giveupReason}`:null;},
    start(){if(active||ended)return inFlight;active=true;inFlight=tick();return inFlight;},
    stop(){active=false;ended=true;if(timer!==null)clock.clearTimeout(timer);timer=null;},
  };
}
