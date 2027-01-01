import {choiceSize} from './choice-layout.js';
import {createAnswerController} from './answer.js';

// 全文を読んでいる間も送信欄を画面下端に保ち、最後の本文が隠れない余白を取る。
function observeActions(container,actions) {
  if(!globalThis.ResizeObserver)return ()=>{};
  const dialog=container.closest?.('dialog');
  const observer=new ResizeObserver(()=>{
    const height=actions.getBoundingClientRect().height;
    if(height>0)dialog?.style.setProperty('--answer-actions-height',`${height}px`);
  });
  observer.observe(actions,{box:'border-box'});
  return ()=>{observer.disconnect();dialog?.style.removeProperty('--answer-actions-height');};
}

// フォームだけを描画し、ボードの定期描画とは寿命を分ける。
export function mountAnswerForm({container,ask,decorate=()=>{},actionsContainer=null,staleNotice=null,compact=false,leadWorking,waiterAlive=true,send,taskId,draft='',onDraftChange=()=>{},onSuccess=()=>{},onPhaseChange=()=>{},onClose=()=>{},clock={now:()=>Date.now(),setTimeout:(...args)=>globalThis.setTimeout(...args),clearTimeout:id=>globalThis.clearTimeout(id)}}) {
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const button=(text,action)=>{const n=node('button',text);n.type='button';n.addEventListener('click',action);return n;};
  let disabledReason=null,destroyed=false,closeTimer,selectedChoice=null,stopObserving=()=>{},noteOpen=Boolean(draft),details;
  const warning=node('small','押すとすぐ記録され、取り消せません');
  warning.setAttribute('tabindex','-1');
  const question=node('p',ask.question);question.className='answer-question';
  decorate(question);
  const choices=node('div');choices.className='answer-choices';
  choices.dataset.size=choiceSize(ask.choices.map(o=>o.text));
  const controls=[];
  const submit=choice=>{if(disabledReason===null&&!destroyed)void controller.submit(choice,note.value);};
  for(const option of ask.choices){const b=button(`${option.id}. ${option.text}${option.recommended?' ★':''}`,()=>{if(compact){selectedChoice=option.id;render();}else submit(option.id);});b.className='answer-choice'+(option.recommended?' recommended':'');decorate(b);choices.append(b);controls.push(b);}
  const work=ask.form==='work',summary=node('summary','文章で答える');
  const label=node('label',work?'補足（できないときは理由。2000 字まで）':'自由記述（2000 字まで）');label.htmlFor='answer-note';
  const note=node('textarea');note.id='answer-note';note.name='note';note.maxLength=2000;note.rows=4;note.value=draft;
  const updateWarning=()=>{warning.textContent=compact?'送ると回答が記録され、取り消せません':note.value?'押すと補足も一緒に記録され、取り消せません':'押すとすぐ記録され、取り消せません';};
  note.addEventListener('input',()=>{onDraftChange(note.value);updateWarning();});
  const sendButton=button('この答えを送る',()=>submit(compact?selectedChoice:null));
  const selectedIndex=()=>ask.choices.findIndex(o=>o.id===selectedChoice);
  const cancelButton=button('選択を取り消す',()=>{
    const previous=controls[selectedIndex()];
    selectedChoice=null;render();previous?.focus();
  });
  const jumpButton=button('選択肢へ',()=>{
    (notices[0]??controls[0])?.scrollIntoView?.({block:'start'});
    controls[0]?.focus({preventScroll:true});
  });
  const selection=node('p');selection.className='answer-selection';selection.setAttribute('role','status');
  const actions=actionsContainer??node('div');actions.className='answer-actions';
  const message=node('p');message.className='answer-message';message.setAttribute('role','status');
  const notices=[...(!waiterAlive?[node('p',taskId==='cos'?'CoS は待ち受けていません。記録すると、CoS が見張りで気づいてから受け取ります':'主担当は待ち受けていません。記録すると、CoS が知らせて受け取らせます')]:[]),...(leadWorking?[node('p','主担当が動いています。pane で直接答えたなら、ここでは答えないでください')]:[])];
  function layout() {
    stopObserving();
    details=node(compact||work?'div':'details');details.open=work||noteOpen||Boolean(note.value);
    if(compact||work)details.append(label,note);else details.append(summary,label,note,sendButton);
    if(!compact&&!work)details.addEventListener('toggle',()=>{noteOpen=details.open;});
    if(compact){
      choices.setAttribute('role','group');choices.setAttribute('aria-label','選択肢');
      actions.replaceChildren(message,selection,jumpButton,cancelButton,sendButton);actions.hidden=false;
      decorate(question);
      container.replaceChildren(question,...notices,choices,details,warning);
      if(!actionsContainer)container.append(actions);
    }else{
      actions.replaceChildren();actions.hidden=true;
      choices.removeAttribute?.('role');choices.removeAttribute?.('aria-label');
      for(const control of controls)control.removeAttribute?.('aria-pressed');
      container.replaceChildren(warning,...notices,choices,details,message);
    }
    updateWarning();
    stopObserving=compact?observeActions(container,actions):()=>{};
  }
  layout();
  function render() {
    if(destroyed)return;
    const state=controller.state,locked=disabledReason!==null||['sending','done'].includes(state.phase);
    for(const b of [...controls,sendButton])b.disabled=locked||!state.ready;
    note.disabled=locked;
    const reason=state.phase==='done'?'':disabledReason??'';
    const text=!compact||!reason||state.phase==='sending'?state.message:state.phase==='failed'?state.message+'\n'+reason:reason;
    const detailReason=compact?'':reason;
    if(staleNotice&&staleNotice.textContent!==detailReason)staleNotice.textContent=detailReason;
    if(message.textContent!==text)message.textContent=text;
    if(compact)renderCompactActions(locked||!state.ready);
  }
  function renderCompactActions(locked){
    const selected=ask.choices[selectedIndex()];
    controls.forEach((control,index)=>control.setAttribute('aria-pressed',String(ask.choices[index]===selected)));
    jumpButton.hidden=Boolean(selected);
    jumpButton.disabled=locked;
    cancelButton.hidden=selection.hidden=!selected;
    cancelButton.disabled=locked||!selected;
    selection.textContent=selected?'選択中: '+selected.id+'. '+selected.text:'';
    decorate(selection);
  }
  const controller=createAnswerController({send,taskId,form:ask.form,clock,onChange:state=>{
    if(state.succeeded)onSuccess();
    if(destroyed)return;
    render();onPhaseChange(state.phase);
    if(state.succeeded){closeTimer=clock.setTimeout(()=>{if(!destroyed)onClose();},1000);}
  }});
  const keydown=event=>{
    if(destroyed||disabledReason!==null||event.isComposing||event.repeat||event.ctrlKey||event.altKey||event.metaKey||['textarea','input'].includes(event.target?.tagName?.toLowerCase())||event.target?.isContentEditable)return;
    const index=ask.choices.findIndex(o=>o.id===+event.key);
    if(/^[1-8]$/.test(event.key)&&index>=0&&!controls[index].disabled){event.preventDefault();controls[index].focus();}
  };
  const preventSubmit=event=>event.preventDefault();
  container.addEventListener('keydown',keydown);container.addEventListener('submit',preventSubmit);render();
  return {
    get phase(){return controller.state.phase;},
    setCompact(value){
      if(destroyed||compact===value)return;
      const focused=document.activeElement;
      // 広い幅では選択肢を押すとすぐ記録されるので、Enter が効く所に残さない。
      const leavingActions=compact&&[sendButton,cancelButton,jumpButton,...controls].includes(focused);
      compact=value;layout();render();
      if(leavingActions){
        warning.focus();
        return;
      }
      if(focused?.isConnected&&container.contains(focused)){
        focused.focus({preventScroll:true});
        if(compact)focused.scrollIntoView?.({block:'nearest'});
      }
    },
    disable(reason=''){disabledReason=reason;render();},
    enable(){disabledReason=null;render();},
    destroy(){stopObserving();actions.replaceChildren();actions.hidden=true;destroyed=true;controller.dispose();clock.clearTimeout(closeTimer);container.removeEventListener('keydown',keydown);container.removeEventListener('submit',preventSubmit);},
  };
}
