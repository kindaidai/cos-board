export function answerMessage(status,body,taskId) {
  if(status===201)return `記録しました。${taskId==='cos'?'CoS が':'主担当が'}受け取ります`;
  if(status===409&&body.code==='already_answered') {
    const a=body.answer,who={board:'ボード',cos:'CoS',pane:'主担当',lead:'主担当'};
    return a?`先に記録された答え: ${who[a.by]??a.by}・${a.at}・${a.choiceText||a.note}`:'この問いは答え済みです';
  }
  return body.error??`送信できませんでした（HTTP ${status}）`;
}
export function createAnswerController({send,taskId,onChange=()=>{},clock={now:()=>Date.now(),setTimeout:(...args)=>globalThis.setTimeout(...args),clearTimeout:id=>globalThis.clearTimeout(id)}}) {
  let state={phase:'empty',message:'',ready:false,succeeded:false},pending;
  const readyAt=clock.now()+400;
  const update=patch=>{state={...state,...patch};onChange(state);};
  const timer=clock.setTimeout(()=>update({ready:true}),400);
  return {
    get state(){return state;},
    dispose(){clock.clearTimeout(timer);},
    submit(choice,note='') {
      if(pending)return pending;
      if(state.phase==='done'||clock.now()<readyAt)return Promise.resolve();
      if(choice===null&&!note.trim()){update({message:'選択肢を選ぶか、文章を入力してください'});return Promise.resolve();}
      update({phase:'sending',message:'送信しています…'});
      pending=Promise.resolve().then(()=>send({choice,note})).then(({status,body})=>update({phase:status===201||body.code==='already_answered'?'done':'failed',succeeded:status===201,message:answerMessage(status,body,taskId)}),error=>update({phase:'failed',message:`送信できません: ${error.message}`})).finally(()=>{pending=null;});
      return pending;
    },
  };
}
