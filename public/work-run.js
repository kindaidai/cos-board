export const createWorkRunStore=()=>new Map();
export const workRunKey=(taskId,ask,step)=>JSON.stringify([taskId,ask.number,ask.openId,step.index,step.sha256]);
export function workRunEntry(store,taskId,ask,step){const key=workRunKey(taskId,ask,step);if(!store.has(key))store.set(key,{armedAt:null,pending:false,submittedAttempt:null,message:''});const value=store.get(key);if(!value.pending&&value.submittedAttempt!==null&&step.attempt>=value.submittedAttempt&&step.canRun)value.submittedAttempt=null;return value;}
export function createOperationPoller({refresh,enabled=()=>true,clock={now:()=>Date.now(),setTimeout:(...args)=>globalThis.setTimeout(...args),clearTimeout:id=>globalThis.clearTimeout(id)}}){
 let timer=null,until=0,open=false,run=null;
 const active=()=>enabled()&&(clock.now()<until||open&&run?.steps.some(s=>['starting','running'].includes(s.state)));
 function schedule(){if(timer!==null){clock.clearTimeout(timer);timer=null;}if(active())timer=clock.setTimeout(async()=>{timer=null;try{if(active())await refresh();}finally{schedule();}},3000);}
 return {sent(){until=clock.now()+6000;schedule();},update(isOpen,current){open=isOpen;run=current;schedule();},stop(){if(timer!==null)clock.clearTimeout(timer);timer=null;}};
}
