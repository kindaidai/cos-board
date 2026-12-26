import {COS_TASK_ID} from '../contract.js';
import {mergeAskTargets} from '../parse/ask.js';
import {workCommands} from '../parse/work-commands.js';
import {askCodeLines} from '../parse/ask-code.js';
import {production} from './production.js';

function numberedSteps(text){
  const steps=[];
  let active=false,step=null;
  for(const line of text.split(/\r?\n/)){
    if(/^#{1,2}\s/.test(line)){
      active=/^##\s+手順\s*#*\s*$/.test(line);
      step=null;
      continue;
    }
    if(!active)continue;
    if(/^\s*\d+[.)]\s+/.test(line)){
      step=[];
      steps.push(step);
    }
    step?.push(line);
  }
  return steps.map(lines=>lines.join('\n'));
}

function hasLaterWork(text){
  const steps=numberedSteps(text);
  const lastMerge=steps.findLastIndex(step=>step.includes('マージ'));
  return steps.slice(lastMerge+1).some(step=>
    !/しない|出ない|待つ/.test(step)&&
    (production.test(step)||/リリース|デプロイ|deploy|apply|staging\s*に出す/i.test(step)));
}

export function mergeAuto(ask,prStatuses,enabled=true){
  if(ask.form!=='work'||!ask.title.startsWith('[マージ]'))return;
  const text=ask.body??'';
  const urls=ask.paneOnly?[]:mergeAskTargets(text);
  const merged=urls.length>0&&urls.every(url=>prStatuses?.entries.get(url)?.status?.state==='merged');
  const block=(code,reason)=>({code,reason});
  const blocked=!enabled?block('disabled','設定で止めています'):
    ask.paneOnly?block('pane_only','本人が pane で答える札です'):
    !urls.length?block('targets','対象の PR を特定できません'):
    !askCodeLines(text).next().done||workCommands(text).length?block('commands','コマンドが含まれています'):
    hasLaterWork(text)?block('later_work','マージの後の作業が書かれています'):
    !prStatuses?block('github_off','GitHub の取得が無効です'):
    prStatuses.ghMissing&&!merged?block('github_off','gh が見つかりません'):
    !ask.canAnswer?block('not_answerable',ask.answerBlocked?.reason??'ボードから答えられません'):null;
  return {urls,auto:blocked===null,merged,blocked};
}

export function autoAsks(board,{includeUnavailable=false}={}){
  const cards=[...(board.drafts??[]),...(board.columns??[]).flatMap(c=>c.cards)];
  return cards.flatMap(card=>card.kind!=='task'||card.id===COS_TASK_ID?[]:(card.asks??[])
    .filter(a=>a.state==='waiting'&&a.canAnswer&&!a.paneOnly&&a.openId&&a.merge?.urls.length&&
      (a.merge.auto||includeUnavailable&&a.merge.blocked?.code==='github_off'))
    .map(ask=>({id:card.id,ask,key:card.id+':'+ask.number+':'+ask.openId})));
}

export const mergeTargetUrls=board=>[...new Set(autoAsks(board,{includeUnavailable:true}).flatMap(({ask})=>ask.merge.urls))];
