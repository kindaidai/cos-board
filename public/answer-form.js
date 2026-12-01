import {observeOverflow} from './overflow.js';
import {createAnswerController} from './answer.js';

// フォームだけを描画し、ボードの定期描画とは寿命を分ける。
export function mountAnswerForm({container,ask,leadWorking,waiterAlive=true,send,taskId,draft='',onDraftChange=()=>{},onSuccess=()=>{},onPhaseChange=()=>{},onClose=()=>{},clock={now:()=>Date.now(),setTimeout:(...args)=>globalThis.setTimeout(...args),clearTimeout:id=>globalThis.clearTimeout(id)}}) {
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const button=(text,action)=>{const n=node('button',text);n.type='button';n.addEventListener('click',action);return n;};
  let disabled=false,destroyed=false,closeTimer;
  const warning=node('small','押すとすぐ記録され、取り消せません');
  const choices=node('div');choices.className='answer-choices';
  const controls=[];
  const submit=choice=>{if(!disabled&&!destroyed)void controller.submit(choice,note.value);};
  for(const option of ask.choices){const b=button(`${option.id}. ${option.text}${option.recommended?' ★':''}`,()=>submit(option.id));b.className='answer-choice'+(option.recommended?' recommended':'');choices.append(b);controls.push(b);}
  const work=ask.form==='work';
  const details=node(work?'div':'details'),summary=node('summary','文章で答える');
  details.open=work||Boolean(draft);
  const label=node('label',work?'補足（できないときは理由。2000 字まで）':'自由記述（2000 字まで）');label.htmlFor='answer-note';
  const note=node('textarea');note.id='answer-note';note.name='note';note.maxLength=2000;note.rows=4;note.value=draft;
  const updateWarning=()=>{warning.textContent=note.value?'押すと補足も一緒に記録され、取り消せません':'押すとすぐ記録され、取り消せません';};
  updateWarning();
  note.addEventListener('input',()=>{onDraftChange(note.value);updateWarning();});
  const sendButton=button('この答えを送る',()=>submit(null));
  if(work)details.append(label,note);else details.append(summary,label,note,sendButton);
  const message=node('p');message.setAttribute('role','status');
  container.replaceChildren(warning,...(!waiterAlive?[node('p',taskId==='cos'?'CoS は待ち受けていません。記録すると、CoS が見張りで気づいてから受け取ります':'主担当は待ち受けていません。記録すると、CoS が知らせて受け取らせます')]:[]),...(leadWorking?[node('p','主担当が動いています。pane で直接答えたなら、ここでは答えないでください')]:[]),choices,details,message);
  const stopOverflow=observeOverflow(container);
  function render() {
    if(destroyed)return;
    const state=controller.state,locked=disabled||['sending','done'].includes(state.phase);
    for(const b of [...controls,sendButton])b.disabled=locked||!state.ready;
    note.disabled=locked;message.textContent=state.message;
  }
  const controller=createAnswerController({send,taskId,form:ask.form,clock,onChange:state=>{
    if(state.succeeded)onSuccess();
    if(destroyed)return;
    render();onPhaseChange(state.phase);
    if(state.succeeded){closeTimer=clock.setTimeout(()=>{if(!destroyed)onClose();},1000);}
  }});
  const keydown=event=>{
    if(destroyed||disabled||event.isComposing||event.repeat||event.ctrlKey||event.altKey||event.metaKey||['textarea','input'].includes(event.target?.tagName?.toLowerCase())||event.target?.isContentEditable)return;
    const index=ask.choices.findIndex(o=>o.id===+event.key);
    if(/^[1-8]$/.test(event.key)&&index>=0&&!controls[index].disabled){event.preventDefault();controls[index].focus();}
  };
  const preventSubmit=event=>event.preventDefault();
  container.addEventListener('keydown',keydown);container.addEventListener('submit',preventSubmit);render();
  return {get phase(){return controller.state.phase;},disable(){disabled=true;render();},enable(){disabled=false;render();},destroy(){stopOverflow();destroyed=true;controller.dispose();clock.clearTimeout(closeTimer);container.removeEventListener('keydown',keydown);container.removeEventListener('submit',preventSubmit);}};
}
