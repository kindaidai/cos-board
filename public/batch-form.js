import {createBatchController,resultMessage} from './batch.js';

export function showBatch({document,rows,send,onResults}){
  const dialog=document.getElementById('batch');
  const node=(tag,text)=>{
    const el=document.createElement(tag);
    el.textContent=text;
    return el;
  };
  const close=node('button','閉じる'),submit=node('button',''),warning=node('p',''),status=node('div','');
  status.setAttribute('role','status');
  const fields=new Map();
  let timer;
  const controller=createBatchController(rows,send,update);
  function update(){
    const count=controller.active.length;
    close.disabled=controller.phase==='sending';
    submit.disabled=!controller.canSend();
    submit.textContent=close.disabled?'送信中…':count+' 件を推奨どおり送る';
    warning.textContent=count?'送ると '+count+' 件の回答が記録され、取り消せません':'送れる札がありません';
    for(const [row,{check,message}] of fields){
      const removed=!controller.active.includes(row);
      if(removed)message.textContent='問いまたは権限が変わったため選択を外しました';
      if(check)check.disabled=removed||controller.phase!=='confirm';
    }
  }
  function destroy(){
    clearTimeout(timer);
    controller.destroy();
    dialog.oncancel=null;
    if(dialog.open)dialog.close();
    dialog.replaceChildren();
  }
  close.onclick=destroy;
  dialog.oncancel=event=>{event.preventDefault();if(!close.disabled)destroy();};
  dialog.replaceChildren(close,node('h2','推奨の回答を確かめる'));
  for(const row of rows){
    const section=node('section',''),message=node('p','');
    section.append(node('h3','【'+row.label+'】'+row.title),node('strong','送る答え: '+row.answer),node('pre',row.body));
    let check;
    if(row.needsRead){
      const label=node('label','');
      check=node('input','');check.type='checkbox';
      check.addEventListener('change',()=>controller.mark(row.key,check.checked));
      label.append(check,node('span','読んだ'));
      section.append(label);
    }
    fields.set(row,{check,message});
    section.append(message);
    dialog.append(section);
  }
  submit.addEventListener('click',async()=>{
    const result=await controller.submit();
    if(!result)return;
    submit.hidden=warning.hidden=true;
    const results=result.body.results;
    if(!results){status.textContent=result.body.error;return;}
    for(const entry of results)status.append(node('p',resultMessage(entry)));
    onResults(results,controller.active);
    if(results.length===rows.length&&results.every(entry=>entry.status===201))timer=setTimeout(destroy,1000);
  });
  dialog.append(warning,submit,status);
  update();
  dialog.showModal();
  return {sync:controller.sync,destroy};
}
