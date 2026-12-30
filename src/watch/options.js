import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {stateDirectory} from '../io/token.js';
import {BATCH_ID} from './store.js';

export function parseEventOptions(args,env=process.env,home=homedir()) {
 const options={cosRoot:home+'/develop/.cos',herdrPath:'herdr',stateDir:stateDirectory(env,home),intervalMs:1000,settleMs:1000,urgentSettleMs:3000,maxFailures:300,maxLedgerFailures:30,startupRetries:5,batchCooldownMs:30000,answerRepeatMs:120000,done:[]};
 const numbers={'--urgent-settle-ms':'urgentSettleMs','--max-ledger-failures':'maxLedgerFailures','--startup-retries':'startupRetries','--interval-ms':'intervalMs','--settle-ms':'settleMs','--max-failures':'maxFailures','--batch-cooldown-ms':'batchCooldownMs','--answer-repeat-ms':'answerRepeatMs'};
 for(let i=0;i<args.length;i+=2) {
  const key=args[i],value=args[i+1];if(!value)throw new Error('引数の値が必要です');
  if(key==='--done'){if(!BATCH_ID.test(value))throw new Error('控えのIDが不正です');options.done.push(value);}
  else if(key==='--cos-root'||key==='--herdr'){const expanded=value==='~'?home:value.startsWith('~/')?home+value.slice(1):value;options[key==='--cos-root'?'cosRoot':'herdrPath']=key==='--cos-root'||expanded.includes('/')?resolve(expanded):expanded;}
  else if(numbers[key]){if(!/^\d+$/.test(value)||!Number.isSafeInteger(+value)||+value<1)throw new Error('時間と回数は正の整数です');options[numbers[key]]=+value;}
  else throw new Error('未知の引数です: '+key);
 }
 return options;
}
