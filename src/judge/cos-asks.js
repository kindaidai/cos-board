import {COS_TASK_ID} from '../contract.js';
import {taskAsks} from './task-asks.js';
import {askState,heartbeatAlive} from '../answer/state.js';
import {cosAnswerability} from '../answer/answerability.js';

// CoS は台帳や旧方式の回答印を持たず、公開した記録だけを扱う。
export function buildCosAsks({source,cos,herdr,now,enabled,reserved=false}) {
  if(reserved)return {asks:[],error:`ID ${COS_TASK_ID} は CoS の確認用です。台帳の行を別の ID にしてください`,needsCheck:null,waiter:{alive:false}};
  const {records=[],heartbeat,lead:leadSource,asks}=source??{};
  const lead=leadSource?.kind==='text'?leadSource.text.split(/\r?\n/)[0].replace(/\s/g,''):null;
  const questions=taskAsks({asks,records,legacy:false});
  const deliveryInProgress=Boolean(lead)&&records.some(record=>{
    const elapsed=Number(now)-Date.parse(record.answer?.at);
    return !record.ambiguous&&record.open?.session===lead&&['answered','acked'].includes(askState(record))&&elapsed>=0&&elapsed<=600000;
  });
  for(const ask of questions.asks)if(['waiting','error'].includes(ask.state)) {
    const record=records.find(r=>r.number===ask.number);
    const result=cosAnswerability({enabled,cos,lead,herdr,ask:{...ask,open:record?.open},heartbeat,deliveryInProgress,now});
    ask.canAnswer=result.ok;
    ask.answerBlocked=result.ok?null:{code:result.code,reason:result.reason};
  }
  const failed=questions.asks.find(a=>a.state==='error');
  const late=questions.asks.find(a=>a.state==='answered'&&Number(now)-Date.parse(a.answer?.at)>=60000);
  const changed=questions.asks.find(a=>a.rewritten&&!['applied','withdrawn'].includes(a.state));
  const needsCheck=failed?`CoS の確認の記録を読めない（${COS_TASK_ID}-${failed.number}: ${failed.error}）`:
    late?`答えが届いていない可能性（${COS_TASK_ID}-${late.number}）`:
    changed?`公開後に確認が書き換えられた（${COS_TASK_ID}-${changed.number}）`:null;
  return {asks:questions.asks,error:questions.askError,needsCheck,waiter:{alive:heartbeatAlive(heartbeat,lead,Number(now))}};
}
