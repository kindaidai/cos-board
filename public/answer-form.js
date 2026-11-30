import {createAnswerController} from './answer.js';

// フォームだけを描画し、ボードの定期描画とは寿命を分ける。
export function mountAnswerForm({container,ask,leadWorking,send,onPhaseChange=()=>{},clock}) {
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const button=(text,action)=>{const n=node('button',text);n.type='button';n.addEventListener('click',action);return n;};
  let disabled=false,destroyed=false,draft='';
  const controller=createAnswerController({send,clock,onChange:state=>{if(!destroyed){render();onPhaseChange(state.phase);}}});
  const choose=id=>{if(disabled)return;controller.select(id,draft);controller.arm();};
  function render() {
    if(destroyed)return;
    const state=controller.state;
    const content=[];
    const actions=node('div');actions.className='answer-actions';
    if(['armed','sending','done','failed'].includes(state.phase)) {
      const option=ask.choices.find(o=>o.id===state.choice);
      if(option)content.push(node('p',`${option.id}. ${option.text}`));
      if(state.note)content.push(node('pre',state.note));
      if(state.phase==='armed') {
        content.push(node('p','取り消せません。変えるときは CoS から新しい依頼として頼みます'));
        if(leadWorking)content.push(node('p','主担当が動いています。pane で直接答えたなら、ここでは答えないでください'));
        const confirm=button('確定',()=>{if(!disabled)void controller.confirm();});confirm.disabled=disabled||!state.confirmReady;
        actions.append(confirm,button('やめる',()=>controller.cancel()));
      } else if(state.phase==='sending')content.push(node('p','送信しています…'));
      else {const message=node('p',state.message);message.setAttribute('role','status');content.push(message);if(state.phase==='failed')content.push(button('戻る',()=>controller.cancel()));}
    } else {
      const choices=node('div');choices.className='answer-choices';
      for(const option of ask.choices){const b=button(`${option.id}. ${option.text}${option.recommended?' ★':''}`,()=>choose(option.id));b.className='answer-choice'+(option.recommended?' recommended':'');choices.append(b);}
      const details=node('details'),summary=node('summary','文章で答える');
      const label=node('label','自由記述（2000 字まで）');label.htmlFor='answer-note';
      const note=node('textarea');note.id='answer-note';note.name='note';note.maxLength=2000;note.rows=4;note.value=draft;
      note.addEventListener('input',()=>{ // 入力中のDOM・フォーカスは置き換えない。
        draft=note.value;
      });
      const send=button('この答えを送る',()=>{if(disabled)return;controller.select(null,note.value);controller.arm();});
      details.append(summary,label,note,send);content.push(choices,details);
      if(state.message){const message=node('p',state.message);message.setAttribute('role','status');content.push(message);}
    }
    container.replaceChildren(...content,actions);
    if(disabled)disable();
    if(state.phase==='armed')actions.children[1]?.focus();
  }
  function disable() {
    disabled=true;
    const visit=n=>{if(['button','textarea','input'].includes(n.tagName?.toLowerCase()))n.disabled=true;for(const child of n.children??[])visit(child);};visit(container);
  }
  function enable() {
    if(['sending','done'].includes(controller.state.phase)||!disabled)return;
    disabled=false;render();
  }
  const keydown=event=>{
    if(destroyed||disabled||event.isComposing||event.repeat||event.ctrlKey||event.altKey||event.metaKey||['textarea','input'].includes(event.target?.tagName?.toLowerCase())||event.target?.isContentEditable)return;
    if(['empty','selected'].includes(controller.state.phase)&&/^[1-8]$/.test(event.key)&&ask.choices.some(o=>o.id===+event.key)){event.preventDefault();choose(+event.key);}
  };
  const submit=event=>{event.preventDefault();if(!disabled&&!destroyed&&controller.state.phase==='armed')void controller.confirm();};
  container.addEventListener('keydown',keydown);
  container.addEventListener('submit',submit);
  render();
  return {get phase(){return controller.state.phase;},disable,enable,destroy(){destroyed=true;controller.dispose();container.removeEventListener('keydown',keydown);container.removeEventListener('submit',submit);}};
}
