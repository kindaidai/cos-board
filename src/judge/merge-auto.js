import {COS_TASK_ID} from '../contract.js';
import {mergeAskTargets} from '../parse/ask.js';
import {workCommands} from '../parse/work-commands.js';

export function mergeAuto(ask,prStatuses,enabled=true){
  if(ask.form!=='work'||!ask.title.startsWith('[マージ]'))return;
  const text=ask.body??'';
  const urls=ask.paneOnly?[]:mergeAskTargets(text);
  const merged=urls.length>0&&urls.every(url=>prStatuses?.entries.get(url)?.status?.state==='merged');
  const block=(code,reason)=>({code,reason});
  const blocked=!enabled?block('disabled','設定で止めています'):
    ask.paneOnly?block('pane_only','本人が pane で答える札です'):
    !urls.length?block('targets','対象の PR を特定できません'):
    /`{3}|~{3}|^\s*! /m.test(text)||workCommands(text).length?block('commands','コマンドが含まれています'):
    !prStatuses?block('github_off','GitHub の取得が無効です'):
    !ask.canAnswer?block('not_answerable',ask.answerBlocked?.reason??'ボードから答えられません'):null;
  return {urls,auto:blocked===null,merged,blocked};
}

export function autoAsks(board){
  const cards=[...(board.drafts??[]),...(board.columns??[]).flatMap(c=>c.cards)];
  return cards.flatMap(card=>card.kind!=='task'||card.id===COS_TASK_ID?[]:(card.asks??[])
    .filter(a=>a.state==='waiting'&&a.canAnswer&&!a.paneOnly&&a.openId&&a.merge?.auto&&a.merge.urls.length)
    .map(ask=>({id:card.id,ask,key:card.id+':'+ask.number+':'+ask.openId})));
}

export const mergeTargetUrls=board=>[...new Set(autoAsks(board).flatMap(({ask})=>ask.merge.urls))];
