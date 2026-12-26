import {findAsk} from './turn-view.js';
import {answerMessage} from './answer.js';

export const batchLimit=30;
export const batchKey=turn=>JSON.stringify([turn.taskId,parseInt(turn.askFile),turn.openId]);
export const selectable=turn=>turn.canAnswer&&!turn.paneOnly&&turn.batch?.eligible;

export function selectBatch(selected,turns){
  const next=new Map(selected);
  for(const turn of turns){
    if(next.size>=batchLimit)break;
    if(selectable(turn))next.set(batchKey(turn),turn.batch.choice);
  }
  return next;
}

export function reconcileBatch(selected,turns,canWrite){
  const next=new Map();
  if(canWrite)for(const turn of turns){
    const key=batchKey(turn);
    if(selectable(turn)&&selected.get(key)===turn.batch.choice)next.set(key,turn.batch.choice);
  }
  return next;
}

export function batchSnapshot(board,selected){
  const rows=[];
  for(const turn of board.turns){
    const key=batchKey(turn);
    if(!selected.has(key))continue;
    const {ask}=findAsk(board,turn);
    const choice=selected.get(key);
    const option=ask?.choices.find(o=>o.id===choice);
    if(!option||!ask.body||ask.openId!==turn.openId||!ask.canAnswer)return [];
    rows.push({key,label:turn.label,title:ask.title,body:ask.body,answer:option.text,needsRead:turn.batch.needsRead,
      item:{taskId:turn.taskId,ask:ask.number,openId:turn.openId,choice}});
  }
  return rows;
}

export function resultMessage({taskId,ask,status,body}){
  const message=status===201?'記録しました':answerMessage(status,body,taskId);
  return '【'+taskId+'-'+ask+'】'+message;
}

export function createBatchController(rows,send,update){
  let phase='confirm',ready=false,active=rows;
  const read=new Set();
  const canSend=()=>phase==='confirm'&&ready&&active.length>0&&active.every(row=>!row.needsRead||read.has(row.key));
  const timer=setTimeout(()=>{ready=true;update();},400);
  return {
    get phase(){return phase;},
    get active(){return active;},
    canSend,
    mark(key,value){if(value)read.add(key);else read.delete(key);update();},
    sync(selected){
      if(phase!=='confirm')return;
      active=active.filter(row=>selected.has(row.key));
      update();
    },
    async submit(){
      if(!canSend())return;
      phase='sending';update();
      const items=active.map(({item,key})=>({...item,read:read.has(key)}));
      let result;
      try{result=await send({items});}
      catch{result={body:{error:'送信結果を確認できません。ボードを更新してください'}};}
      if(phase==='closed')return;
      phase='done';update();
      return result;
    },
    destroy(){clearTimeout(timer);phase='closed';}
  };
}
