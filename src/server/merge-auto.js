import {autoAsks,mergeTargetUrls} from '../judge/merge-auto.js';

export function createMergePoller({enabled=true,answers,board,refresh,onMergeTargets,invalidate,log,now},interval){
  let timer,running,stopped=false;
  const failures=new Map();
  const stopping=()=>stopped||!enabled||!answers?.enabled;
  function failure(key,reason,retryAt=0){
    if(failures.get(key)?.reason!==reason)log(`${new Date(now()).toISOString()} merge-auto ${key} ${reason}`);
    failures.set(key,{reason,retryAt});
  }
  async function poll(){
    if(stopping())return;
    const value=await board();
    if(stopping())return;
    const current=autoAsks(value);
    const keys=new Set(current.map(item=>item.key));
    for(const key of failures.keys())if(key!=='board'&&!keys.has(key))failures.delete(key);
    const targets=mergeTargetUrls(value);
    if(!targets.length)return;
    await onMergeTargets?.(targets);
    if(stopping())return;
    const ready=new Set(current.filter(({key,ask})=>ask.merge.merged&&!(failures.get(key)?.retryAt>now())).map(item=>item.key));
    if(!ready.size)return;
    const fresh=await refresh();
    if(stopping())return;
    for(const {id,key,ask} of autoAsks(fresh)){
      if(!ready.has(key)||!ask.merge.merged)continue;
      const urls=ask.merge.urls;
      const note='自動: GitHub で PR のマージを確かめて、ボードが「済んだ」を入れました（本人は押していません）。確かめたのはマージだけです: '+urls.join(' ');
      if(stopping())return;
      let result;
      try{
        result=await answers.submit({id,ask:ask.number,choice:1,note,actor:{role:'board',session:null},
          expectOpenId:ask.openId,auto:{reason:'pr-merged',urls},stopping});
      }catch{result={code:'storage'};}
      if(result.code==='ok'){
        invalidate();
        log(`${new Date(now()).toISOString()} answer ${id} ${ask.number} ${result.answer.answerId.slice(0,8)} board auto=pr-merged`);
      }
      if(stopping())return;
      if(result.code==='invalid')failure(key,/^[a-z_]+$/.test(result.reason)?result.reason:'invalid',now()+300000);
      else if(result.code==='storage')failure(key,'storage');
      else failures.delete(key);
    }
  }
  function schedule(){
    if(stopping()||timer||running)return;
    timer=setTimeout(tick,interval);
    timer.unref();
  }
  function tick(){
    if(running)return running;
    clearTimeout(timer);timer=null;
    running=poll().then(()=>{failures.delete('board');},()=>failure('board','read_failed')).finally(()=>{
      running=null;schedule();
    });
    return running;
  }
  return {schedule,tick,stop(){stopped=true;clearTimeout(timer);return running;}};
}
