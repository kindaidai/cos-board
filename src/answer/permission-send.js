import {createHash} from 'node:crypto';import {LIMITS} from '../contract.js';
export const permissionSendReasons={disabled:'ボードからの操作は有効になっていません',unreadable:'ボードからは答えられません。画面を厳密に読めません',seq_unknown:'ボードからは答えられません。確認の番号を読めません',already_sent:'番号は送信済みです。続けては送りません',option_missing:'その選択肢はありません',permission_changed:'確認が変わりました。閉じて読み直してください',not_blocked:'もう許可の確認で止まっていません',sending:'この pane に送っている最中です'};
export function permissionToken({paneId,seq,permission:p}){return createHash('sha256').update(JSON.stringify([1,paneId,seq,p.tool,p.origin,p.description,p.command,p.notice,p.question,p.options.map(o=>[o.number,o.text,o.kind])])).digest('hex');}
export function permissionSendView({enabled,paneId,seq,permission,attempt=null}){
 const token=permission?.readable&&Number.isSafeInteger(seq)&&seq>=0?permissionToken({paneId,seq,permission}):null;
 const code=!enabled?'disabled':!permission?.readable?'unreadable':token===null?'seq_unknown':attempt?'already_sent':null;
 return {sendable:code===null,code,reason:code?permissionSendReasons[code]:null,token,attempt:attempt?{number:attempt.number,at:attempt.at,left:attempt.left??null}:null};
}
export function createPermissionSends(){const entries=new Map();return {entries:()=>new Map([...entries].map(([k,v])=>[k,{...v}])),claim(token,entry){if(entries.has(token)||entries.size>=LIMITS.permissionSends)return false;entries.set(token,{...entry,left:null});return true;},settle(token,patch){if(entries.has(token))entries.set(token,{...entries.get(token),...patch});},release:token=>entries.delete(token)};}
