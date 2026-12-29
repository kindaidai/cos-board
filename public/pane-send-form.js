import {choiceSize} from './choice-layout.js';
import {checkPaneSend,paneSendText} from './pane-send-text.js';
export function mountPaneSendForm({container,view,onSubmit,onCancel,draft={},onDraftChange=()=>{},clock={now:()=>Date.now(),setTimeout:(...a)=>setTimeout(...a),clearTimeout:id=>clearTimeout(id)}}){
 let current=view,choice=draft.choice??null,destroyed=false;const readyAt=clock.now()+400;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const choices=node('div');choices.className='answer-choices';const buttons=[];
 choices.dataset.size=choiceSize(view.ask.choices.map(o=>o.text));
 for(const option of view.ask.choices){const b=node('button',`${option.id}. ${option.text}`);b.type='button';b.addEventListener('click',()=>{if(b.disabled)return;choice=choice===option.id?null:option.id;changed();});buttons.push([b,option.id]);choices.append(b);}
 const label=node('label','本人の言葉（2000 字まで）');label.htmlFor='pane-send-note';
 const note=node('textarea');note.id='pane-send-note';note.maxLength=2000;note.rows=4;note.value=draft.note??'';note.addEventListener('input',changed);
 const target=node('p'),preview=node('pre');preview.className='pane-send-preview';const message=node('p');message.setAttribute('role','status');
 const submit=node('button','この文を打ち込む');submit.type='button';submit.addEventListener('click',()=>{if(!submit.disabled)onSubmit({choice,note:note.value,text:preview.textContent});});
 const cancel=node('button','予約を取り消す');cancel.type='button';
 cancel.addEventListener('click',()=>{if(current.canCancel)onCancel(current);});
 function changed(){onDraftChange({choice,note:note.value});render();}
 function render(){if(destroyed)return;const locked=!current.canSubmit;
  submit.textContent=current.kind==='reserve'?'手が空いたら届ける（予約）':'この文を打ち込む';
  cancel.hidden=current.kind!=='queued';cancel.disabled=!current.canCancel;
  choices.hidden=label.hidden=note.hidden=preview.hidden=submit.hidden=['queued','cancelling'].includes(current.kind);
  const invalid=checkPaneSend({...view.ask,choice,note:note.value});preview.textContent=paneSendText({...view.ask,choice,note:note.value});target.textContent=`打ち込む先: 場所 ${current.workspace?.number??current.workspace?.id??'不明'} · ${current.paneId??'不明'} · ${current.leadStatus}`;for(const [b,id] of buttons){b.disabled=locked;b.setAttribute('aria-pressed',String(choice===id));}note.disabled=locked;submit.disabled=locked||!!invalid||clock.now()<readyAt;message.textContent=current.message||invalid||'';}
 const prevent=e=>e.preventDefault();container.addEventListener('submit',prevent);container.replaceChildren(choices,label,note,target,preview,message,submit,cancel);render();const timer=clock.setTimeout(render,400);
 return {update(next){current=next;render();},destroy(){destroyed=true;clock.clearTimeout(timer);container.removeEventListener('submit',prevent);}};
}
