import {workRunEntry,createWorkRunStore} from './work-run.js';
const cautions={'phone-login':'スマホで承認できます',production:'本番の語を含みます','mac-browser':'Mac のブラウザで承認が要ります。スマホだけでは終わりません','mac-clipboard':'Mac のクリップボードを使います'};
export function mountWorkRunForm({container,taskId,ask,workspace,canRunWork,send,store=createWorkRunStore(),document=globalThis.document,clock={now:()=>Date.now(),setTimeout:(...args)=>globalThis.setTimeout(...args),clearTimeout:id=>globalThis.clearTimeout(id)}}){
 let current={ask,workspace,canRunWork},destroyed=false,timer=null;
 const node=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;};
 const button=(text,action,disabled=false)=>{const b=node('button',text);b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{if(!b.disabled)action();});return b;};
 const recordFor=step=>workRunEntry(store,taskId,current.ask,step);
 function allowed(step,entry){return current.canRunWork&&current.ask.run?.runnable&&step.canRun&&!entry.pending&&entry.submittedAttempt===null;}
 async function submit(index){const a=current.ask,step=a.run?.steps.find(s=>s.index===index);if(!step)return;const entry=recordFor(step);if(!allowed(step,entry)||entry.armedAt===null||clock.now()-entry.armedAt<400)return;entry.armedAt=null;entry.pending=true;entry.submittedAttempt=step.attempt+1;entry.message='実行を送っています…';render();
  try{const result=await send({taskId,ask:a.number,openId:a.openId,step:index,commandSha256:step.sha256});if(result.status>=400&&result.status<500||result.status===500||result.body.started===false)entry.submittedAttempt=null;entry.message=result.status===200?(result.body.started?'実行を始めました':'開始を確認しています。Mac のタブも確かめてください'):(result.body.error??'実行の状態を確認してください');}catch{entry.message='始まったか分かりません。Mac の場所を確かめてください。ボードからはやり直せません';}finally{entry.pending=false;if(!destroyed)render();}
 }
 function render(){if(destroyed)return;clock.clearTimeout(timer);container.replaceChildren();const {ask:a,workspace:w,canRunWork}=current;if(!canRunWork||!a?.run)return;const location=w?.number??w?.id??'不明';let next=Infinity;
  for(const step of a.run.steps){const entry=recordFor(step),box=node('section',undefined,'work-step');box.append(node('h3',`コマンド ${step.index+1}/${a.run.steps.length}`));for(const caution of step.cautions)box.append(node('span',cautions[caution],'badge'));box.append(node('pre',step.command,'work-command'));
   if(step.login){const link=node('a','承認のページを開く','work-login-link');link.href=step.login.url;link.target='_blank';link.rel='noopener noreferrer';box.append(link);if(step.login.code)box.append(node('p',`確認コード ${step.login.code}`,'work-login-code'),node('p','ページに出るコードがこれと同じか確かめてから許可してください'));}
   if(!a.run.runnable){box.append(node('p',a.run.reason,'work-reason'));container.append(box);continue;}
   if(step.state==='starting')box.append(node('p',`開始を確認しています · 場所 ${location} · ${step.paneId??''}`,'work-state'));
   if(step.state==='running'){const seconds=Math.max(0,Math.floor((clock.now()-Date.parse(step.startedAt??''))/1000))||0;box.append(node('p',`実行中 ${Math.floor(seconds/60)} 分 ${seconds%60} 秒 · 場所 ${location} · ${step.paneId??''}`,'work-state'));}
   if(['succeeded','failed'].includes(step.state)){const time=step.finishedAt?new Date(step.finishedAt).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}):'';box.append(node('p',`${step.exitCode===null?'シグナル '+(step.signal??'不明')+' で終了':'終了コード '+step.exitCode}${time?'（'+time+'）':''}${step.state==='succeeded'?'。下の「済んだ」を押すと記録します':''}`,'work-state'));}
   if(step.state==='unknown')box.append(node('p',`始まったか分かりません。Mac の場所 ${location} を確かめてください。ボードからはやり直せません`,'work-state'));
   if(step.state==='ready'&&step.attempt>0)box.append(node('p','始まらなかったことを確認しました。もう一度実行できます','work-state'));
   if(allowed(step,entry)){if(entry.armedAt!==null){const wait=Math.max(0,400-(clock.now()-entry.armedAt));box.append(node('p',`Mac の場所 ${location} に新しいタブを作って走らせます。取り消せません`),button('実行する（確定）',()=>void submit(step.index),wait>0),button('やめる',()=>{entry.armedAt=null;render();}));if(wait>0)next=Math.min(next,wait);}else box.append(button(step.attempt>0?'もう一度実行する':'実行する',()=>{entry.armedAt=clock.now();render();}));}
   if(step.cautions.includes('phone-login')){box.append(node('p','承認のページで許可すると、Mac のコマンドが先に進みます','work-hint'));if(!step.login&&step.state==='running')box.append(node('p','承認の URL を待っています','work-hint'));}else box.append(node('p',`入力や承認を待っているかもしれません。Mac の場所 ${location} のタブを見てください`,'work-hint'));
   if(step.tail){box.append(node('p',`出力の末尾（伏せ字 ${step.masked} か所）`),node('pre',step.tail.join('\n'),'work-tail'));}
   if(entry.message){const status=node('p',entry.message,'work-status');status.setAttribute('role','status');box.append(status);}container.append(box);
  }
  if(Number.isFinite(next))timer=clock.setTimeout(render,next);
 }
 render();return {update(value){current={...current,...value};render();},destroy(){destroyed=true;clock.clearTimeout(timer);}};
}
