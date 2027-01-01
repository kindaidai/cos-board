import {slackIntakeView,slackIntakeKey,intakeWarning,stageText} from './slack-intake-view.js';
import {observeOverflow} from './overflow.js';
import {createWorkRunStore,createOperationPoller} from './work-run.js';
import {mountWorkRunForm} from './work-run-form.js';
import {createPermissionSendStore} from './permission-send.js';
import {slackView,slackKey} from './slack-view.js';
import {pairTransition,pollSettings} from './pair.js';
import {prStageView,prSummary,prFold,detailReferences} from './pr-view.js';
import {createPaneSendStore,paneSendState,submitPaneSend,cancelPaneSend} from './pane-send.js';
import {mountPaneSendForm} from './pane-send-form.js';
import {renderPermission,permissionVersion} from './permission-view.js';
import {parseMarkdown,renderMarkdown,parseDisplayInline,displayText} from './markdown.js';
import {decorateMentions,refreshMentionNames} from './slack-mentions.js';
import {questionBody} from './question-body.js';
import {addMediaLinks} from './media-links.js';
import {createRenderGate,createActivationGuard,hasReadingSelection,allowActivation,nonemptySelection,addCopyButtons,copyButton} from './reading.js';
import {readToken} from './token.js';
import {mountAnswerForm} from './answer-form.js';
import { COS_TASK_ID, findAsk, deadlineView, askDetailTarget, turnView, groupMergeTurns, turnFilterView, turnFilterPress, turnFilterReceive, detailContent, questionView } from './turn-view.js';
import { createPoller } from './poller.js';
import { createFocusController, focusKey } from './focus.js';
import { createCloseController } from './close.js';
import { paneView } from './pane-view.js';
import { cardView } from './card-view.js';
import { summaryLines } from './summary-lines.js';

let permissionSendStore=createPermissionSendStore();
let storage;
try{storage=window.sessionStorage;}catch{/* 保存不可でもページ内で使う */}
const polling=pollSettings(window.location?.hostname);
const token=polling.remote?null:readToken({location:window.location,storage,history:window.history});
const writeHeaders=()=>({'Content-Type':'application/json',...(!polling.remote?{'X-CoS-Board-Token':token}:{})});
let pairing={phase:'ready',generation:0,error:''};
const modalMedia=window.matchMedia?.('(max-width: 700px)');
let stopRail=null;
function updateDetailLayout(){
  const compact=modalMedia?.matches===true;
  dialog.dataset.compactAnswer=String(compact);
  answerForm?.setCompact(compact);
}
modalMedia?.addEventListener('change',()=>{if(dialog.open&&detailTarget?.mode==='ask')updateDetailLayout();});
const state = {data:null, fetchedAt:null, connected:null};
const reopenState={sending:false,message:''};
async function reopenBoard() {
  if(polling.remote||reopenState.sending)return;
  reopenState.sending=true;reopenState.message='';render(state);
  try {
    const response=await fetch('/api/reopen',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if(!response.ok){const result=await response.json();reopenState.message=typeof result.error==='string'?result.error:`HTTP ${response.status}`;}
    else reopenState.message='新しいタブで開きました。このタブは閉じてかまいません';
  } catch {
    reopenState.message='ブラウザを開けませんでした';
  } finally {reopenState.sending=false;render(state);}
}
const time = new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) {
    node.textContent = text;
    if(['p','li','h3'].includes(tag)&&/\*\*|`/.test(String(text)))node.replaceChildren(...parseDisplayInline(text).map(part=>renderMarkdown(part,document)));
  }
  return node;
};
const mention=node=>{
  decorateMentions(node,{names:state.data?.slackNames,document});
  return node;
};
async function openMedia(path) {
  try {
    const response=await fetch('/api/media-open',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path})});
    if(response.status===204)return {ok:true};
    return {ok:false,message:(await response.json()).error};
  } catch { return {ok:false,message:'ボードと通信できませんでした'}; }
}
async function sendFocus(target) {
  const feedback = document.getElementById('focus-status');
  feedback.textContent = 'Herdr の場所を開いています…';
  try {
    const response = await fetch('/api/focus',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(target)});
    if (!response.ok) {const data = await response.json();throw new Error(data.error || `HTTP ${response.status}`);}
    feedback.textContent = `Herdr の ${focusKey(target)} を開きました`;
  } catch (error) {feedback.textContent = `場所を開けません: ${error.message}`;}
}
// DOMの寿命ではなく対象単位で保持し、定期描画で二重送信の印を失わない。
const focusController = createFocusController({sendFocus, onChange:() => render(state)});
function focus(target) {
  if(state.data?.canOperateMac===false||pairing.phase!=='ready')return;
  if (!activation.allows(window.getSelection?.())) return;
  void focusController.focus(target);
}
async function sendClose(id) {
  const feedback = document.getElementById('focus-status');
  feedback.textContent = `Herdr の ${id} を閉じています…`;
  try {
    const response = await fetch('/api/close',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspaceId:id})});
    if (!response.ok) {const data = await response.json();throw new Error(data.error || `HTTP ${response.status}`);}
    feedback.textContent = `Herdr の ${id} を閉じました`;
  } catch (error) {feedback.textContent = `閉じられません: ${error.message}`;}
}
const closeController = createCloseController({sendClose, onChange:() => render(state)});
function closeButton(text, className, id, onClick) {
  const button = element('button',`open-workspace close-workspace ${className}`,text);
  button.type = 'button'; button.dataset.focusId = `${className}:${id}`;
  button.addEventListener('click',event=>{event.stopPropagation();onClick();});
  return button;
}
// 台帳で完了したタスクだけに出す。押したあと「閉じる（確定）」をもう一度押すまで送らない。
function closeActions(id, label) {
  const actions = element('div','close-actions');
  if (closeController.isPending(id)) {
    const button = closeButton('閉じています…','pending',id,()=>{}); button.disabled = true; actions.append(button);
  } else if (closeController.isArmed(id)) {
    actions.append(closeButton(`場所 ${label} を閉じる（確定）`,'armed',id,()=>void closeController.confirm(id)),
      closeButton('やめる','cancel',id,()=>closeController.cancel(id)));
  } else actions.append(closeButton(`場所 ${label} を閉じる`,'arm',id,()=>closeController.arm(id)));
  return actions;
}
let turnFilter={category:null,known:new Set()},filterRevision=0;
let detailTarget=null,openedReferences=null,referenceVersion=null,prFoldOpen=false;
let detailKey=null,answerForm=null,answerTarget=null,permissionSnapshot=null;
let paneSendStore=createPaneSendStore();
const paneDrafts=new Map();
let paneForm=null,paneTarget=null,workForm=null;
let workRunStore=createWorkRunStore();
const operationPoller=createOperationPoller({refresh:()=>poller.refresh(),enabled:()=>polling.remote&&!document.hidden&&pairing.phase==='ready'});
function paneViewFor(turn,openedToken){
  const initial=paneSendState({board:state.data,turn});
  const changed=paneTarget?.token===openedToken&&paneTarget?.changed;
  const view=paneSendState({board:state.data,turn,openedToken:changed?'changed':openedToken,local:paneSendStore.get(openedToken??initial.token)});
  if(openedToken&&paneTarget?.token===openedToken&&view.kind==='queued'){
    const local=paneSendStore.get(openedToken);
    // 応答を失った予約は一覧で初めて ID が分かる。
    if(local?.phase==='unknown'||local?.phase==='queued'&&local.queueId===view.queueId)paneTarget.queueId??=view.queueId;
    if(paneTarget.queueId!==view.queueId)return {...view,canCancel:false,message:'予約が別の画面で入れ直されました。開き直してください'};
  }
  if(view.kind==='queued'&&paneSendStore.get(view.token)?.phase==='unknown')paneSendStore.set(view.token,{phase:'queued',queueId:view.queueId});
  if(openedToken&&paneTarget?.token===openedToken&&view.kind==='changed')paneTarget.changed=true;
  return view;
}
function paneSending(){return paneTarget&&['sending','cancelling'].includes(paneSendStore.get(paneTarget.token)?.phase);}
function paneActions(turn){const view=paneViewFor(turn);if(['ready','reserve','queued','lead-busy'].includes(view.kind))return closeButton(view.kind==='queued'?'予約中（開く）':'この pane へ送る','pane-send',turn.key,()=>openDetail(turn,'pane'));if(['sent','unknown','blocked'].includes(view.kind))return element('p','turn-meta',view.message);return null;}
function updatePaneForm(){if(paneForm&&paneTarget)paneForm.update(paneViewFor(paneTarget.turn,paneTarget.token));}
const answerDrafts=new Map();
const dialog=document.getElementById('detail');
let outsidePointer=null;
const activation=createActivationGuard();
document.addEventListener('pointerdown',event=>activation.begin(event),true);
document.addEventListener('pointermove',event=>activation.move(event),true);
document.addEventListener('pointerup',event=>activation.move(event),true);
document.addEventListener('keydown',()=>activation.keyboard(),true);
const outside=event=>{
  if(event.target!==dialog)return false;
  const r=dialog.getBoundingClientRect();
  return event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom;
};
dialog.addEventListener('pointerdown',event=>{outsidePointer=outside(event)?{id:event.pointerId,x:event.clientX,y:event.clientY}:null;});
dialog.addEventListener('pointerup',event=>{
  const dismiss=outsidePointer!==null&&outsidePointer.id===event.pointerId&&outside(event)&&activation.allows(window.getSelection?.())&&allowActivation(outsidePointer,event,window.getSelection?.());
  outsidePointer=null;
  if(dismiss&&answerForm?.phase!=='sending'&&!paneSending())dialog.close();
});
dialog.addEventListener('pointercancel',()=>{outsidePointer=null;});
dialog.addEventListener('cancel',event=>{if(answerForm?.phase==='sending'||paneSending())event.preventDefault();});
dialog.addEventListener('submit',event=>{if(answerForm?.phase==='sending'||paneSending())event.preventDefault();});
dialog.addEventListener('close',()=>{
  disposeDetailForms();
  operationPoller.update(false,null);
  outsidePointer=null;detailTarget=null;openedReferences=null;referenceVersion=null;
});
const cards=data=>[...data.drafts,...data.columns.flatMap(c=>c.cards)];
const showColumn=column=>!(column.key==='lost' && column.available===true && column.cards.length===0);
function targetAsk(turn){return findAsk(state.data,turn);}
function answerButton(turn){return closeButton(turn.form==='work'?'進める':'答える','turn-answer',turn.key,()=>openDetail(turn,true));}
function setDetailSubject(subject='') {
  const node=document.getElementById('detail-subject');
  if(node)node.textContent=node.title=subject??'';
}
function disposeDetailForms(){
  stopRail?.();stopRail=null;
  workForm?.destroy();workForm=null;
  paneForm?.destroy();paneForm=null;paneTarget=null;
  answerForm?.destroy();answerForm=null;answerTarget=null;
  permissionSnapshot?.view.destroy?.();permissionSnapshot=null;
}
function clearDetailRail(){
  disposeDetailForms();
  for(const id of ['work-run','pane-send-form','answer-form'])document.getElementById(id)?.replaceChildren();
  const permissionActions=document.getElementById('permission-actions');
  if(permissionActions){permissionActions.replaceChildren();permissionActions.hidden=true;}
  return permissionActions;
}
function openDetail(turn,answer=false) {
  if(answerForm?.phase==='sending'||paneSending())return;
  const permissionActions=clearDetailRail();
  const compact=modalMedia?.matches===true;
  dialog.dataset.compactAnswer=String(compact);
  const content=detailContent(state.data,turn);
  setDetailSubject(content.subject);
  document.getElementById('detail-title').textContent=content.title;
  document.getElementById('detail-subtitle').textContent=content.subtitle;
  delete document.getElementById('detail-subtitle').dataset.deadline;
  delete document.getElementById('detail-subtitle').dataset.deadlinePrefix;
  document.getElementById('detail-stale').textContent='';
  const {ask:detailAsk,card:detailCard}=targetAsk(turn);
  if(turn.kind==='permission'){
    const current=state.data.turns.find(t=>t.key===turn.key)??turn;
    permissionSnapshot={version:permissionVersion(current,content.body),changed:false};
    const subtitle=[turn.title,turn.taskId,'場所 '+(turn.workspace?.number??turn.workspace?.id??'不明'),turn.paneId,turn.label?'【'+turn.label+'】':null].filter(Boolean).join(' · ');
    document.getElementById('detail-subtitle').textContent=subtitle;
    permissionSnapshot.view=renderPermission({container:document.getElementById('detail-body'),actions:permissionActions,permission:current.permission,fallback:content.body,turn:current,onFocus:focus,canPermissionSend:state.data.canPermissionSend===true,permissionSendStore,onPermissionSend:async body=>{const result=await sendWrite('/api/permission-send',body);operationPoller.sent();void poller.refresh();return result;},canOperateMac:state.data.canOperateMac!==false,document});
  } else {
    const body=document.getElementById('detail-body');
    const target=detailAsk&&detailCard?.kind==='task'?askDetailTarget(detailCard,detailAsk):turn;
    const focusTarget=turnView({...turn,...target},Date.now()).focusTarget;
    const guidance=[];
    if(detailAsk?.needsMac)guidance.push(element('span','badge','Mac が要る'));
    if(detailAsk?.paneOnly){const available=['ready','reserve','queued','lead-busy'].includes(paneViewFor(turn).kind);guidance.push(element('p','alert warn',available?`本人が場所 ${target.workspace?.number??target.workspace?.id??'不明'} の pane に直接書くか、この画面の送る欄から打ち込みます。答えの記録は主担当が行います`:`本人が場所 ${target.workspace?.number??target.workspace?.id??'不明'} の pane に直接書いて進めます。ボードと CoS からは答えを送れません`));}
    if(focusTarget&&state.data.canOperateMac!==false)guidance.push(closeButton('場所 '+(target.workspace.number??target.workspace.id)+' ↗','detail-focus',turn.key,()=>focus(focusTarget)));
    if([...content.title].length>24)guidance.push(element('h3','detail-full-title',content.title));
    const contents=[];
    if(detailAsk?.body){
      const prepared=questionBody(content.body,Boolean(answer&&detailAsk.canAnswer&&state.data.canWrite&&detailAsk.choices?.length));
      const markdown=renderMarkdown(parseMarkdown(prepared.body),document);markdown.className='markdown-content';
      mention(markdown);
      addMediaLinks(markdown,document,{canOpen:state.data.canOperateMac!==false,open:openMedia});
      contents.push(...prepared.metadata.map(line=>element('p','question-metadata',line)),markdown);
    }else contents.push(element('pre','',content.body));
    body.replaceChildren(...guidance,...contents);
    addCopyButtons(body,document);
  }
  detailTarget={mode:turn.kind==='permission'?'permission':'ask',key:turn.key,taskId:turn.taskId};
  prFoldOpen=false;openedReferences={ticket:turn.ticket??detailCard?.ticket??null,prs:turn.prs??detailCard?.prs??[]};
  referenceVersion=null;
  renderReferences();
  detailKey=turn.key;
  if(detailAsk){const due=deadlineView(detailAsk.deadline,Date.now()),subtitle=document.getElementById('detail-subtitle');const prefix=content.subtitle+(turn.label?' · 【'+turn.label+'】':'');subtitle.textContent=prefix+(due?' · '+due.text:'');if(due){subtitle.dataset.deadline=detailAsk.deadline;subtitle.dataset.deadlinePrefix=prefix;}}
  if(answer){
    const {card,ask}=targetAsk(turn);
    if(!ask?.paneOnly&&ask?.canAnswer&&state.data.canWrite){
      answerTarget={taskId:turn.taskId,file:turn.askFile,openId:ask.openId};
      const draftKey=JSON.stringify([turn.key,ask.openId]);
      answerForm=mountAnswerForm({
        decorate:mention,
        taskId:turn.taskId,container:document.getElementById('answer-form'),actionsContainer:document.getElementById('answer-actions'),ask,compact,leadWorking:card.leadWorking,waiterAlive:card.waiter?.alive!==false,
        draft:answerDrafts.get(draftKey)??'',onDraftChange:note=>answerDrafts.set(draftKey,note),
        onSuccess:()=>answerDrafts.delete(draftKey),onClose:()=>dialog.close(),
        staleNotice:document.getElementById('detail-stale'),
        send:async value=>{
          return sendWrite('/api/answer',{taskId:turn.taskId,ask:ask.number,openId:ask.openId,...value});
        },
      });
    }
  }
  const paneView=paneViewFor(turn),paneContainer=document.getElementById('pane-send-form');
  if((answer==='pane'||['ready','reserve','queued','lead-busy','sent','unknown'].includes(paneView.kind))&&paneContainer&&paneView.ask){
    const token=paneView.token;paneTarget={turn,token,queueId:paneView.queueId};
    paneForm=mountPaneSendForm({container:paneContainer,view:paneView,draft:paneDrafts.get(token),onDraftChange:value=>paneDrafts.set(token,value),
    onCancel:async current=>{
      if(!current.canCancel)return;
      const pending=cancelPaneSend({store:paneSendStore,token,body:{taskId:turn.taskId,ask:paneView.ask.number,token:current.token,queueId:current.queueId},send:body=>sendWrite('/api/pane-send-cancel',body)});
      updatePaneForm();await pending;updatePaneForm();render(state);void poller.refresh();
    },onSubmit:async value=>{
      if(!paneViewFor(turn,token).canSubmit)return;
      const pending=submitPaneSend({store:paneSendStore,token,body:{taskId:turn.taskId,ask:paneView.ask.number,token,...value},send:body=>sendWrite('/api/pane-send',body)});
      updatePaneForm();await pending;
      const result=paneSendStore.get(token);
      if(paneTarget?.token===token&&result?.phase==='queued')paneTarget.queueId=result.queueId;
      updatePaneForm();render(state);void poller.refresh();
    }});
  }
  const workContainer=document.getElementById('work-run');
  if(workContainer&&detailAsk?.run){workForm=mountWorkRunForm({container:workContainer,taskId:turn.taskId,ask:detailAsk,workspace:detailCard?.workspace,canRunWork:state.data.canRunWork===true,store:workRunStore,document,send:async body=>{try{return await sendWrite('/api/work-run',body);}finally{operationPoller.sent();void poller.refresh();}}});}
  dialog.showModal();
  const rail=document.getElementById('detail-rail');
  if(rail)stopRail=observeOverflow(rail);
  operationPoller.update(true,detailAsk?.run);
}
function renderReferences() {
  const box=document.getElementById('detail-ticket');
  if(!box||!detailTarget||detailTarget.mode==='slack')return;
  const references=detailReferences(state.data,detailTarget,openedReferences);
  const stages=new Map((state.data.prStages??[]).map(s=>[s.url,s]));
  const items=[...(references.ticket?[{label:references.ticket.key,url:references.ticket.url}]:[]),...references.prs];
  const views=items.map(reference=>prStageView(stages.get(reference?.url)));
  const version=JSON.stringify([items,views]);
  if(referenceVersion===version)return;
  referenceVersion=version;
  box.replaceChildren();
  // 問いのモーダルでは PR の欄を件数だけに畳み、問いの中身を先に読ませる。
  const fold=prFold(detailTarget.mode,references.prs.length)?element('details','pr-fold'):null;
  if(fold){
    fold.open=prFoldOpen;
    fold.append(element('summary','',prSummary(references.prs,state.data.prStages)));
    fold.addEventListener('toggle',()=>{prFoldOpen=fold.open;});
  }
  items.forEach((reference,i)=>{
    if(!reference||typeof reference.url!=='string')return;
    const row=element('div','pr-reference'),link=element('a'),url=element('span','',reference.url);
    link.append(element('span','',reference.label+' '),url);link.href=reference.url;link.target='_blank';link.rel='noopener noreferrer';
    row.append(link,copyButton(url,document));
    const view=views[i];
    if(view){
      row.append(element('p','pr-headline '+view.tone,view.headline));
      const steps=element('ol','pr-steps');
      for(const step of view.steps)steps.append(element('li',step.done?'complete':'',step.text));
      row.append(steps);
      if(view.notes.length){const notes=element('ul','pr-notes');for(const note of view.notes)notes.append(element('li','',note));row.append(notes);}
    }
    (fold&&(i>0||!references.ticket)?fold:box).append(row);
  });
  if(fold)box.append(fold);
}
function openCardDetail(card,mode) {
  if(answerForm?.phase==='sending'||paneSending())return;
  clearDetailRail();
  dialog.dataset.compactAnswer='false';
  detailKey=null;detailTarget={mode,taskId:card.id};
  openedReferences={ticket:card.ticket??null,prs:card.prs??[]};referenceVersion=null;
  setDetailSubject();
  document.getElementById('detail-title').textContent=mode==='slack'?'Slack の件':'PR の段階';
  const subtitle=document.getElementById('detail-subtitle');subtitle.textContent=card.title+' · '+card.id;
  delete subtitle.dataset.deadline;delete subtitle.dataset.deadlinePrefix;
  document.getElementById('detail-body').replaceChildren();document.getElementById('detail-stale').textContent='';
  if(mode==='slack'){document.getElementById('detail-ticket')?.replaceChildren();slackVersion=null;slackFoldOpen=false;slackReferenceOpen=false;}else renderReferences();
  dialog.showModal();if(mode==='slack')renderSlackDetail(state.data);
}
function openPrDetail(card){openCardDetail(card,'prs');}
function openSlackDetail(card){openCardDetail(card,'slack');}
function detailButton(turn,label,scope='list') {
  return closeButton(label,'turn-detail',scope+':'+turn.key,()=>openDetail(turn));
}
function appendQuestion(parent, source) {
  const view=questionView(source);
  if (view.question) parent.append(mention(element('p','turn-question',view.question)));
  if (view.options.length) {
    const list=element('ul','turn-options');
    for (const option of view.options) list.append(mention(element('li',option.recommended ? 'recommended' : '',option.text)));
    parent.append(list);
  }
}
function deadlineNode(value,due){const node=element('p','deadline '+due.className,due.text);node.dataset.deadline=value;return node;}
function elapsedNode(turn,view){const node=element('p','turn-meta',view.since+' · '+view.waited);if(turn.since){node.dataset.since=turn.since;node.dataset.sinceSource=turn.sinceSource??'';}return node;}
function restoreFocus(id){
  if(id)[...document.querySelectorAll('[data-focus-id]')].find(n=>n.dataset.focusId===id)?.focus({preventScroll:true});
}
function turnRow(turn) {
  const view=turnView(turn,Date.now());
  const row=element('div','turn-row');
  row.dataset.category=view.category;
  const description=element('div','turn-description');
  // 再起動の前の古いサーバーは件を返さない。
  const subjectText=turn.subject??turn.title??'';
  const subject=element('strong','turn-subject',subjectText);
  subject.title=subjectText;
  description.append(element('strong','turn-kind',view.categoryLabel),subject);
  if(subjectText===view.summary)mention(subject);
  else description.append(mention(element('p','turn-summary',summaryLines(view.summary).join('\n'))));
  if(turn.needsMac)description.append(element('span','badge','Mac が要る'));
  appendQuestion(description,turn);
  if(turn.merge)description.append(element('p','turn-meta',turn.merge.auto?
    'マージされると、ボードが自動で「済んだ」を入れます':'自動では閉じません: '+turn.merge.blocked.reason));
  if(turn.others?.length){
    const links=element('p','turn-meta','同じ PR の札がほか '+turn.others.length+' 枚: ');
    for(const other of turn.others)links.append(detailButton(other,'【'+other.label+'】','merge'));
    description.append(links);
  }
  const label=turn.label?'【'+turn.label+'】':turn.taskId;
  const meta=[label,subjectText!==turn.title?turn.title:null,view.location].filter(Boolean);
  description.append(element('p','turn-meta',meta.join(' · ')),
    elapsedNode(turn,view));
  const due=deadlineView(turn.deadline,Date.now());
  if(due)description.append(deadlineNode(turn.deadline,due));
  if(turn.answerBlocked)description.append(element('p','turn-meta',turn.answerBlocked));
  const actions=element('div','turn-actions');
  if(!turn.paneOnly&&turn.canAnswer&&state.data.canWrite)actions.append(answerButton(turn));
  const paneAction=paneActions(turn);if(paneAction)actions.append(paneAction);
  if (view.detailLabel) actions.append(detailButton(turn,turn.kind==='permission'&&turn.permissionSend?.sendable&&state.data.canPermissionSend?'読んで答える':view.detailLabel));
  if (view.focusTarget&&state.data.canOperateMac!==false) actions.append(closeButton(turn.kind==='permission'?'この pane に移る':'場所 '+(turn.workspace.number ?? turn.workspace.id)+' ↗','turn-focus',turn.key,()=>focus(view.focusTarget)));
  row.append(description,actions);
  return row;
}
let previousHiddenFresh=0;
function updateTurnFilterStatus(count){
  const status=document.getElementById('turn-filter-status');
  if(!status||count===previousHiddenFresh)return;
  if(count>previousHiddenFresh)status.textContent=`隠れている札に新着 ${count} 件`;
  else if(!count)status.textContent='';
  previousHiddenFresh=count;
}
function filterButtons(buttons){
  const group=element('div','turn-filter');
  group.setAttribute('role','group');group.setAttribute('aria-label','種類で絞り込む');
  for(const {category,label,count,fresh,pressed} of buttons){
    const button=element('button','',label+' '+count+(fresh?'・新着 '+fresh:''));
    button.type='button';button.setAttribute('aria-pressed',String(pressed));
    button.dataset.focusId='turn-filter:'+(category??'all');
    if(category)button.dataset.category=category;
    if(fresh)button.dataset.fresh=String(fresh);
    button.addEventListener('click',()=>{
      updateBoardView(turnFilterPress(groupMergeTurns(state.data.turns),turnFilter,category));
    });
    group.append(button);
  }
  return group;
}
function renderTurns(data,connected,rows) {
  const section=document.getElementById('turns');
  const heading=element('div','turn-heading');
  const title=element('h2','',`あなたの番 ${rows.length} 件`);
  title.tabIndex=-1;title.dataset.focusId='turn-heading';
  heading.append(title,element('p','',data.canWrite?'答えられる問いには「答える」が表示されます':'答えるのは CoS の画面です（札と番号を書く。例: my-task-2 1）'));
  if(!polling.remote&&!data.canWrite&&data.settings?.answers==='on') {
    const warning=element('div','alert warn');
    warning.append(element('span','',token?'ボードが起動し直されました。':'答えるには開き直してください。'));
    const button=element('button','','開き直す');button.type='button';button.title='使えないときは bin/cos-board-up --open で開き直してください';button.disabled=reopenState.sending;
    button.addEventListener('click',reopenBoard);warning.append(button);
    const status=element('p','',reopenState.sending?'ブラウザを開いています…':reopenState.message);status.setAttribute('role','status');warning.append(status);
    heading.append(warning);
  } else if(!polling.remote&&token&&!data.canWrite)heading.append(element('p','alert warn','回答は無効です。回答を有効にして起動してください。'));
  if (data.cos&&data.canOperateMac!==false) heading.append(closeButton(`CoS（場所 ${data.cos.number ?? data.cos.workspaceId}）を開く ↗`,'cos-focus',data.cos.paneId,()=>focus({workspaceId:data.cos.workspaceId,paneId:data.cos.paneId})));
  const {category,known,buttons,visible,hidden,hiddenFresh}=turnFilterView(rows,turnFilter);
  turnFilter={category,known};
  updateTurnFilterStatus(hiddenFresh);
  const content=[heading];
  if(data.turns.length)content.push(filterButtons(buttons));
  const selected=buttons.find(b=>b.pressed);
  if(category)content.push(element('p','turn-filter-note','「'+selected.label+'」の '+visible.length+' 件だけ表示しています。ほか '+hidden+' 件は隠れています'+(hiddenFresh?'（新着 '+hiddenFresh+'）':'')));
  if(!visible.length)content.push(element('p','empty',category?'「'+selected.label+'」の札は、いまありません':'いま、あなたの番はありません'));
  section.replaceChildren(...content,...visible.map(turnRow));
  const staleAsks=[...data.drafts,...data.columns.flatMap(column=>column.cards)]
    .filter(card=>card.kind==='task')
    .flatMap(card=>card.asks.filter(ask=>!ask.answered && ask.stale).map(ask=>askDetailTarget(card,ask)));
  if (staleAsks.length) {
    const summary=element('p','stale-asks');
    summary.append(element('span','',`古い問いの可能性 ${staleAsks.length} 件（数えていません）: `));
    staleAsks.forEach((target,index)=>{
      if (index) summary.append(element('span','','、'));
      summary.append(detailButton(target,target.label ?? `${target.taskId} ask/${target.askFile}`,'stale'));
    });
    section.append(summary);
  }
  section.classList.toggle('stale',connected===false);
  updatePaneForm();
  updateWorkForm();
  if (document.getElementById('detail').open && !permissionSnapshot) {
    if(detailTarget?.mode==='slack')return;
    if(detailTarget?.mode==='prs'){
      document.getElementById('detail-stale').textContent=cards(data).some(c=>c.id===detailTarget.taskId)?'':'このタスクはもうありません';
      return;
    }
    const current=answerTarget?findAsk(data,{taskId:answerTarget.taskId,askFile:answerTarget.file}).ask:null;
    const stale=answerForm?.phase==='done'?false:answerTarget?(!current?.canAnswer||!data.canWrite||current.openId!==answerTarget.openId):!data.turns.some(t=>t.key===detailKey);
    const reason=stale?'この項目はもう待ちではありません':'';
    if(!answerForm)document.getElementById('detail-stale').textContent=reason;
    else if(stale)answerForm.disable(reason);
    else answerForm.enable();
  }
}
function updateWorkForm(){
 const open=dialog.open&&detailTarget?.mode==='ask',target=open?state.data.turns.find(t=>t.key===detailKey):null;
 const current=target?findAsk(state.data,target):{};
 workForm?.update({ask:current.ask,workspace:current.card?.workspace,canRunWork:state.data.canRunWork===true});
 operationPoller.update(Boolean(open),current.ask?.run);
}
function card(value) {
  const isTask = value.kind === 'task';
  const view = cardView(value);
  const article = element('article',`card ${value.needsCheck ? 'needs-check' : ''}`);
  const heading = element('h3','',view.title); heading.title = displayText(view.title);
  article.append(heading,element('p','identifier',view.location));
  if (view.badges.length) {
    const badges = element('div','badges');
    for (const item of view.badges) {
      const badge = element('span','badge',item.text);
      if (item.title) badge.title = item.title;
      badges.append(badge);
    }
    article.append(badges);
  }
  if (view.summary) {
    const summary = element('p','card-summary',summaryLines(view.summary).join('\n'));
    summary.title = displayText(view.summary); article.append(summary);
  }
  for (const ask of view.asks) {
    const box = element('div',ask.stale ? 'ask-box stale-ask' : 'ask-box');
    const turn = askDetailTarget(value,ask);
    const label = (turn.label ? `【${turn.label}】` : '') + ask.title;
    const row = detailButton(turn,label,'card');
    row.className = 'ask-detail'; row.title = label;
    box.append(row);
    if(ask.needsMac)box.append(element('span','badge','Mac が要る'));
    if (!ask.paneOnly && ask.canAnswer && state.data.canWrite) box.append(answerButton(turn));
    const paneAction=paneActions(turn);if(paneAction)box.append(paneAction);
    if (ask.stale) box.append(element('span','turn-meta','古い問いの可能性'));
    const due = deadlineView(ask.deadline,Date.now());
    if (due) box.append(deadlineNode(ask.deadline,due));
    box.addEventListener('click',event=>{event.stopPropagation();openDetail(turn);});
    article.append(box);
  }
  if(view.slack)article.append(closeButton(view.slack.label,'slack-detail '+view.slack.tone,value.id,()=>openSlackDetail(value)));
  if(isTask&&value.prs?.length)article.append(closeButton(prSummary(value.prs,state.data.prStages),'pr-detail',value.id,()=>openPrDetail(value)));
  const canFocus = state.data.canOperateMac!==false&&(isTask ? value.canFocus : true);
  const cardId = isTask ? value.id : value.workspace.id;
  const panes = element('ul','panes');
  for (const pane of view.panes) {
    const view = paneView(pane);
    const line = element('li',`pane${view.waiting ? ' waiting' : ''}`);
    const row = element(canFocus ? 'button' : 'div','pane-open');
    row.title = view.tooltip;
    row.textContent = `${view.status} ${view.heading}${view.roleLabel ? `（${view.roleLabel}）` : ''}`;
    if (canFocus) {
      const target = {workspaceId:value.workspace.id, paneId:pane.paneId};
      row.type = 'button'; row.dataset.focusId = `pane:${value.kind}:${cardId}:${pane.paneId}`;
      if (focusController.isPending(target)) row.setAttribute('aria-disabled','true');
      row.addEventListener('click',event=>{event.stopPropagation();focus(target);});
    }
    line.append(row);
    if (pane.status==='blocked') {
      line.append(element('span','pane-wait','許可待ち'));
      const turn=state.data.turns.find(t=>t.key==='pane:'+pane.paneId);
      if (turn) line.append(detailButton(turn,turnView(turn,Date.now()).detailLabel,'card'));
    }
    panes.append(line);
  }
  if (view.panes.length) article.append(panes);
  if (canFocus) {
    const target = {workspaceId:value.workspace.id};
    const button = element('button','open-workspace',`場所 ${value.workspace.number ?? value.workspace.id} を開く ↗`);
    button.type = 'button'; button.dataset.focusId = isTask ? value.id : value.workspace.id;
    if (focusController.isPending(target)) {
      button.setAttribute('aria-disabled','true'); button.textContent = '場所を開いています…';
    }
    button.addEventListener('click',event=>{event.stopPropagation();focus(target);});
    article.addEventListener('click',()=>focus(target));
    article.classList.add('clickable'); article.append(button);
    if (isTask && value.canClose) article.append(closeActions(value.workspace.id, value.workspace.number ?? value.workspace.id));
  } else if(state.data.canOperateMac!==false) article.append(element('p','unavailable',value.workspace?.present === null ? '場所を確認できません' : '開ける場所がありません'));
  return article;
}


const slackElement=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
function slackAnchor(url){
  const link=slackElement('a','','Slack で開く ↗');
  link.href=url;link.target='_blank';link.rel='noopener noreferrer';
  return link;
}
let intakeVersion=null,intakeFold=null,intakeClock=null;
function showIntakeWarning(text){
  const {summary,warning}=intakeClock;
  if(warning.textContent===(text??''))return;
  summary.className=text?'warn':'';
  warning.textContent=text??'';
}
function renderSlackIntake(data){
  const section=document.getElementById('slack-intake');
  if(!section)return;
  const intake=data.slackIntake,now=Date.now(),key=slackIntakeKey(intake,{now});
  if(key===intakeVersion)return;
  const scrollTop=intakeClock?.list.scrollTop??0;
  const restoreFocus=intakeClock&&document.activeElement===intakeClock.summary;
  intakeVersion=key;intakeClock=null;
  const view=slackIntakeView(intake,{now});
  section.replaceChildren();section.hidden=!view;
  if(!view)return;
  if(view.error){section.append(slackElement('p','slack-problem',view.error));return;}
  const fold=slackElement('details'),summary=slackElement('summary'),warning=slackElement('strong','intake-age');
  fold.open=intakeFold?.open??false;intakeFold=fold;
  summary.append(slackElement('strong','',view.heading),warning);
  if(view.partial)summary.append(slackElement('span','slack-problem',view.partial));
  if(view.latest)summary.append(slackElement('span','intake-latest',view.latest));
  const list=slackElement('div','intake-list');
  intakeClock={summary,warning,list,oldest:intake.oldestPendingAt};
  showIntakeWarning(view.warning);
  for(const row of view.rows){
    const article=slackElement('article','slack-row');article.dataset.slackId=row.id;
    article.append(slackElement('p','slack-meta',row.meta));
    if(row.summary)article.append(slackElement('p','slack-body',row.summary));
    article.append(slackElement('strong','',row.stage));
    for(const route of row.routes)article.append(slackElement('p','',route));
    if(row.url){
      const actions=slackElement('div','slack-actions');
      actions.append(slackAnchor(row.url));article.append(actions);
    }
    list.append(article);
  }
  if(view.omitted)list.append(slackElement('p','slack-meta',view.omitted));
  fold.append(summary,list);section.append(fold);
  if(scrollTop)list.scrollTop=scrollTop;
  if(restoreFocus)summary.focus({preventScroll:true});
}

let slackVersion=null,slackFoldOpen=false,slackReferenceOpen=false;
const slackFailures=new Set(),slackPending=new Set();
function renderSlackDetail(data){
  if(!dialog.open||detailTarget?.mode!=='slack')return;
  const section=document.getElementById('detail-body');if(!section)return;
  const current=cards(data).find(card=>card.kind==='task'&&card.id===detailTarget.taskId),source=data?.slack;
  const feed=source?.ok?{...source,items:current?source.items.filter(item=>item.related?.some(task=>task.id===detailTarget.taskId)):[]}:source;
  for(const id of slackFailures)if(source?.ok&&!source.items.some(item=>item.id===id))slackFailures.delete(id);
  const stages=new Map();
  if(feed?.ok&&data.slackIntake?.ok){
    const ids=new Set(feed.items.map(item=>item.id));
    for(const item of data.slackIntake.items)if(ids.has(item.id))stages.set(item.id,stageText(item));
  }
  const key=JSON.stringify([detailTarget.taskId,current?.title,[...stages],slackKey(feed,{now:Date.now(),canWrite:data?.canWrite}),[...slackFailures],[...slackPending]]);if(key===slackVersion)return;slackVersion=key;
  if(current)document.getElementById('detail-subtitle').textContent=current.title+' · '+current.id;
  section.replaceChildren();
  if(!feed){section.append(slackElement('p','empty','このタスクの Slack の件はありません'));return;}
  const view=slackView(feed,{stages,now:Date.now(),canWrite:data.canWrite,via:polling.remote?'remote':'local',taskId:detailTarget.taskId});
  if(view.error){section.append(slackElement('p','slack-problem',view.error));return;}
  if(view.blocked)section.append(slackElement('p','slack-meta',view.blocked));
  if(!feed.items.length){section.append(slackElement('p','empty','このタスクの Slack の件はありません'));return;}
  function row(value){
    const article=slackElement('article','slack-row'+(value.handled?' slack-handled':''));article.dataset.slackId=value.id;
    article.append(slackElement('strong','',value.to),slackElement('p','slack-meta',value.meta));
    if(value.body)article.append(slackElement('p','slack-body',value.body));
    if(value.unknown)article.append(slackElement('strong','slack-meta',value.unknown));
    if(value.reason)article.append(slackElement('p','slack-meta',value.reason));
    if(value.related)article.append(slackElement('p','slack-meta',value.related));
    article.append(slackElement('p','slack-meta',value.status));
    if(value.stage)article.append(slackElement('p','',value.stage));
    const actions=slackElement('div','slack-actions');
    if(value.url)actions.append(slackAnchor(value.url));
    if(value.action){
      const button=slackElement('button','',value.action.label);button.type='button';button.disabled=slackPending.has(value.id);
      button.addEventListener('click',async()=>{
        if(slackPending.has(value.id))return;slackPending.add(value.id);button.disabled=true;
        try{
          const response=await sendWrite('/api/slack-seen',{id:value.id,seen:value.action.seen});
          if(response.status!==204)throw Error('保存失敗');slackFailures.delete(value.id);await poller.refresh();
        }catch{if(pairing.phase==='ready')slackFailures.add(value.id);}finally{slackPending.delete(value.id);if(!hasReadingSelection(window.getSelection?.(),document))renderSlackDetail(state.data);}
      });actions.append(button);
    }
    article.append(actions);if(slackFailures.has(value.id)){const message=slackElement('p','slack-problem','保存できませんでした');message.setAttribute('role','status');article.append(message);}return article;
  }
  section.append(...view.pending.map(row));if(view.empty)section.append(slackElement('p','empty',view.empty));
  if(view.reference.length){const fold=slackElement('details','slack-reference');fold.open=slackReferenceOpen;fold.addEventListener('toggle',()=>{slackReferenceOpen=fold.open;});fold.append(slackElement('summary','',view.referenceLabel),...view.reference.map(row));section.append(fold);}
  if(view.done.length){const fold=slackElement('details','slack-done');fold.open=slackFoldOpen;fold.addEventListener('toggle',()=>{slackFoldOpen=fold.open;});fold.append(slackElement('summary','',view.doneLabel),...view.done.map(row));section.append(fold);}
  if(view.omitted)section.append(slackElement('p','slack-meta',view.omitted));
  if(view.problem){section.append(slackElement('p','slack-meta',view.problem));for(const problem of view.problems)section.append(slackElement('p','slack-problem',problem));}
}

function render({data,fetchedAt,connected}) {
  if(pairing.phase!=='ready')return;
  const board = document.getElementById('board'), offline = document.getElementById('offline');
  offline.hidden = connected !== false;
  offline.textContent = connected === false ? `サーバーに繋がりません。${fetchedAt ? `${time.format(fetchedAt)} の内容です` : 'まだ取得できていません'}` : '';
  board.classList.toggle('stale',connected === false);
  document.getElementById('connection').textContent = connected === false ? '接続を確認しています' : fetchedAt ? `最終取得 ${time.format(fetchedAt)}` : '取得しています…';
  if (!data) return;
  const macHelp=document.getElementById('mac-operation-help');
  if(macHelp)macHelp.hidden=data.canOperateMac===false;
  const focusedId = document.activeElement?.dataset.focusId;
  document.getElementById('summary').textContent = data.ledger.ok ? `進行中 ${data.ledger.activeCount} / 上限 ${data.ledger.limit ?? '不明'}　 台帳の最終同期 ${data.ledger.lastSync ?? '不明'}` : '台帳を取得できません';
  const alerts = document.getElementById('alerts');
  alerts.replaceChildren(...data.alerts.map(a=>element('p',`alert ${a.level}`,a.message)));
  const drafts = document.getElementById('drafts'); drafts.hidden = data.drafts.length === 0;
  drafts.classList.toggle('stale',connected === false);
  drafts.replaceChildren(element('h2','',`下書き ${data.drafts.length}`),...data.drafts.map(card));
  board.replaceChildren(...data.columns.filter(showColumn).map(column=>{
    const section = element('section',`column ${column.key}`);
    const heading = element('h2','column-heading'); heading.append(element('span','',column.title),element('span','count',String(column.cards.length)));
    section.append(heading);
    if (!column.available) section.append(element('p','empty','取得できません'));
    else if (!column.cards.length) section.append(element('p','empty','なし'));
    section.append(...column.cards.map(card)); return section;
  }));
  const rows=groupMergeTurns(data.turns);
  renderTurns(data,connected,rows);
  renderSlackIntake(data);
  renderSlackDetail(data);
  if(dialog.open)renderReferences();
  document.title = `(${rows.length}) CoS ボード`;
  addCopyButtons(board,document);addCopyButtons(document.getElementById('turns'),document);
  const restoreId=focusedId?.startsWith('turn-filter:')&&!data.turns.length?'turn-heading':focusedId;
  refreshMentionNames(document.querySelectorAll('.slack-mention'),state.data?.slackNames);
  restoreFocus(restoreId);
}
const renderGate=createRenderGate({selected:()=>pairing.phase==='ready'&&hasReadingSelection(window.getSelection?.(),document),render:()=>render(state)});
function updateBoardView(filter=turnFilter){
  // 保留中にデータが元に戻っても、解除や既知の札の消失を反映する。
  if(filter!==turnFilter){turnFilter=filter;filterRevision++;}
  renderGate.update({data:state.data,connected:state.connected,filterRevision});
}
document.addEventListener('selectionchange',()=>{renderGate.flush();if(!hasReadingSelection(window.getSelection?.(),document))renderSlackDetail(state.data);});
// 待ち時間だけは本文のノードを交換せずに更新する。
window.setInterval?.(()=>{if(intakeClock&&!document.hidden)updateElapsed(true);},1000);
function updateElapsed(intakeOnly=false){
  if(intakeClock)showIntakeWarning(intakeWarning(intakeClock.oldest,Date.now()));
  if(intakeOnly)return;
  document.getElementById('connection').textContent=`最終取得 ${time.format(state.fetchedAt)}`;
  for(const node of document.querySelectorAll('[data-deadline]')){
    if(!node.dataset.deadline)continue;
    const due=deadlineView(node.dataset.deadline,Date.now());if(!due)continue;
    if(node.dataset.deadlinePrefix)node.textContent=node.dataset.deadlinePrefix+' · '+due.text;
    else{node.textContent=due.text;node.className='deadline '+due.className;}
  }
  for(const node of document.querySelectorAll('[data-since]'))if(node.dataset.since)node.textContent=turnView({since:node.dataset.since,sinceSource:node.dataset.sinceSource},Date.now()).since+' · '+turnView({since:node.dataset.since,sinceSource:node.dataset.sinceSource},Date.now()).waited;
}
function checkPermissionDetail(data){
  if(!dialog.open||!permissionSnapshot)return;
  const current=data.turns.find(turn=>turn.key===detailKey);
  permissionSnapshot.changed ||= permissionVersion(current,current?detailContent(data,current).body:'')!==permissionSnapshot.version;
  const message=permissionSnapshot.changed?(current?'確認が変わりました。閉じて読み直してください':'もう待っていません'):'';
  document.getElementById('detail-stale').textContent=message;
  if(permissionSnapshot.changed)permissionSnapshot.view.invalidate(message);
}
const poller = createPoller({
  interval:polling.interval,timeout:polling.timeout,
  fetchBoard:async signal=>{
    const generation=pairing.generation;
    const response = await fetch('/api/board',{signal,cache:'no-store',headers:token?{'X-CoS-Board-Token':token}:{}});
    if(response.status===401){const body=await response.json();if(!signal.aborted&&generation===pairing.generation&&body.code==='pair_required')requirePair();throw new Error(body.error??'登録してください');}
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  },
  onData:data=>{
    if(pairing.phase!=='ready')return;
    checkPermissionDetail(data);
    Object.assign(state,{data,fetchedAt:new Date(),connected:true});
    updateBoardView(turnFilterReceive(groupMergeTurns(data.turns),turnFilter));updateElapsed();
    if(!hasReadingSelection(window.getSelection?.(),document))renderSlackDetail(data);
  },
  onError:()=>{if(pairing.phase!=='ready')return;state.connected=false;updateBoardView();},
});
async function sendWrite(path,input){
  const generation=pairing.generation;
  const response=await fetch(path,{method:'POST',headers:writeHeaders(),body:JSON.stringify(input)});
  const body=response.status===204?{}:await response.json();
  if(generation!==pairing.generation)throw Error('ブラウザ登録が必要です');
  if(response.status===401&&body.code==='pair_required'){requirePair();throw Error('ブラウザ登録が必要です');}
  return {status:response.status,body};
}
function renderPair(){
  const section=document.getElementById('pair');if(!section)return;
  section.hidden=pairing.phase==='ready';
  document.getElementById('pair-error').textContent=pairing.error;
  for(const control of document.getElementById('pair-form').querySelectorAll?.('input,button')??[])control.disabled=pairing.phase==='submitting';
}
function requirePair(){
  turnFilter={category:null,known:new Set()};
  updateTurnFilterStatus(0);
  pairing=pairTransition(pairing,{type:'required'});poller.pause();operationPoller.stop();workForm?.destroy();workForm=null;workRunStore=createWorkRunStore();
  Object.assign(state,{data:null,fetchedAt:null,connected:null});
  answerForm?.destroy();answerForm=null;paneForm?.destroy();paneForm=null;
  if(dialog.open)dialog.close();
  answerTarget=null;paneTarget=null;detailTarget=null;detailKey=null;permissionSnapshot=null;openedReferences=null;referenceVersion=null;
  answerDrafts.clear();paneDrafts.clear();paneSendStore=createPaneSendStore();permissionSendStore=createPermissionSendStore();slackFailures.clear();slackPending.clear();slackVersion=null;
  intakeVersion=null;intakeFold=null;intakeClock=null;
  setDetailSubject();
  for(const id of ['board','turns','slack-intake','drafts','alerts','focus-status','answer-form','pane-send-form','work-run','permission-actions','detail-title','detail-subtitle','detail-stale','detail-body','detail-ticket'])document.getElementById(id)?.replaceChildren();
  for(const id of ['turns','drafts','board','alerts','offline','slack-intake']){const node=document.getElementById(id);if(node)node.hidden=true;}
  document.title='CoS ボード';document.getElementById('summary').textContent='';document.getElementById('connection').textContent='ブラウザ登録が必要です';
  renderGate.update({data:null,connected:null});renderPair();
}
document.getElementById('pair-form')?.addEventListener('submit',async event=>{
  event.preventDefault();if(pairing.phase!=='required')return;
  pairing=pairTransition(pairing,{type:'submit'});const generation=pairing.generation;renderPair();
  try{
    const response=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:document.getElementById('pair-code').value})});
    if(response.status!==204){const body=await response.json();throw Error(body.error??'登録できませんでした');}
    pairing=pairTransition(pairing,{type:'paired',generation});
    if(pairing.phase==='ready'){
      document.getElementById('pair-code').value='';
      for(const id of ['turns','board','alerts','slack-intake']){const node=document.getElementById(id);if(node)node.hidden=false;}
      if(!document.hidden)void poller.resume();
    }
  }catch(error){pairing=pairTransition(pairing,{type:'failed',generation,error:error.message});}
  renderPair();
});
const resume=()=>{if(!document.hidden&&pairing.phase==='ready'){void poller.resume();updateWorkForm();}};
document.addEventListener('visibilitychange',()=>document.hidden ? (poller.pause(),operationPoller.stop()) : resume());
window.addEventListener('pagehide',()=>{poller.pause();operationPoller.stop();});
window.addEventListener('pageshow',resume);
if (!document.hidden) void poller.resume();
