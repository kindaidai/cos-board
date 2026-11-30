export function answerMessage(status,body) {
  if(status===201)return '記録しました。主担当が受け取ります';
  if(status===409&&body.code==='already_answered') {
    const a=body.answer,who={board:'ボード',cos:'CoS',pane:'主担当',lead:'主担当'};
    return a?`先に記録された答え: ${who[a.by]??a.by}・${a.at}・${a.choiceText||a.note}`:'この問いは答え済みです';
  }
  return body.error??`送信できませんでした（HTTP ${status}）`;
}
export function createAnswerController({send,onChange=()=>{},clock={now:()=>Date.now(),setTimeout:(...args)=>globalThis.setTimeout(...args),clearTimeout:id=>globalThis.clearTimeout(id)}}) {
  let state={phase:'empty',choice:null,note:'',message:'',confirmReady:false},pending,readyAt=Infinity,timer;
  const disarm=()=>{clock.clearTimeout(timer);readyAt=Infinity;};
  const update=patch=>{state={...state,...patch};onChange(state);};
  return {
    get state(){return state;},
    select(choice,note='') {if(['sending','done'].includes(state.phase))return;update({choice,note,phase:choice!==null||note.trim()?'selected':'empty',message:''});},
    arm() {if(state.phase!=='selected'||(state.choice===null&&!state.note.trim())){update({message:'選択肢を選ぶか、文章を入力してください'});return false;}disarm();readyAt=clock.now()+400;update({phase:'armed',confirmReady:false});timer=clock.setTimeout(()=>{if(state.phase==='armed')update({confirmReady:true});},400);return true;},
    cancel() {if(['armed','failed'].includes(state.phase)){disarm();update({phase:'selected',message:'',confirmReady:false});}},
    dispose:disarm,
    confirm() {
      if(pending)return pending;
      if(state.phase!=='armed'||clock.now()<readyAt)return Promise.resolve();
      disarm();
      const input={choice:state.choice,note:state.note};
      update({phase:'sending'});
      pending=Promise.resolve().then(()=>send(input)).then(({status,body})=>update({phase:status===201||body.code==='already_answered'?'done':'failed',message:answerMessage(status,body)}),error=>update({phase:'failed',message:`送信できません: ${error.message}`})).finally(()=>{pending=null;});
      return pending;
    },
  };
}
