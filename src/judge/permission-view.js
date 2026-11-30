import {parsePermissionScreen} from '../parse/permission-screen.js';

// 読めない場合も、取得できた画面を表示用の上限内でそのまま残す。
export function permissionView(source, agent='claude') {
  const text=source?.ok && typeof source.stdout==='string' ? source.stdout : '';
  const lines=text ? text.split(/\r?\n/).slice(-200).map(line=>[...line].slice(0,2000).join('')) : [];
  const parsed=agent==='claude' && source?.ok ? parsePermissionScreen(text) :
    {ok:false,reason:agent!=='claude' ? 'Claude の許可画面ではありません' : source?.reason??'画面未読'};
  if(!parsed.ok)return {readable:false,reason:parsed.reason,lines};
  const {ok,...content}=parsed;
  return {readable:true,...content};
}
