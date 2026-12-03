export const createPermissionSendStore=()=>new Map();
export function mountPermissionActions({container,permission,turn,send,document,store=new Map(),clock={now:()=>Date.now(),setTimeout:(...args)=>globalThis.setTimeout(...args),clearTimeout:id=>globalThis.clearTimeout(id)}}){
 const token=turn.permissionSend.token,entry=store.get(token)??{phase:'ready',message:''};store.set(token,entry);
 let armed=null,readyAt=clock.now()+400,stale=false,destroyed=false,timer;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const controls=[],message=node('p');message.setAttribute('role','status');
 function update(){for(const b of controls)b.disabled=stale||entry.phase!=='ready'||clock.now()<readyAt;message.textContent=entry.message;}
 function delay(){clock.clearTimeout(timer);timer=clock.setTimeout(()=>{if(!destroyed)update();},Math.max(0,readyAt-clock.now()));}
 async function submit(number){if(stale||entry.phase!=='ready'||clock.now()<readyAt)return;entry.phase='sending';entry.message='送っています…';update();let next='done';try{const result=await send({paneId:turn.paneId,number,token});
  // Herdr がはっきり断ったときは、サーバーも予約を外しているので送り直せる。分からないときは送り直さない。
  if(result.status===502&&result.body?.sent===false)next='ready';
  entry.message=result.status===200?(result.body.left?'送りました。確認を抜けました':'番号は送りましたが、確認が残っています。続けては送りません'):(result.body.error??'送れたか分かりません。続けては送りません');}catch{entry.message='送れたか分かりません。続けては送りません';}finally{entry.phase=next;armed=null;if(!destroyed)render();}}
 function button(text,fn){const b=node('button',text);b.type='button';b.className='permission-option-text';b.addEventListener('click',()=>{if(!b.disabled)fn();});controls.push(b);return b;}
 function render(){controls.length=0;container.replaceChildren();const options=node('ol');options.className='permission-options';for(const option of permission.options){const item=node('li');item.className='permission-option '+option.kind;
  if(armed===option.number){item.append(button(`${option.number}. を送る（確定）`,()=>void submit(option.number)),button('やめる',()=>{armed=null;readyAt=clock.now();render();}));}
  else item.append(button(`${option.number}. ${option.text}`,()=>{if(option.kind==='widen'){armed=option.number;readyAt=clock.now()+400;render();}else void submit(option.number);}));
  const badge=node('span',{once:'今回だけ',widen:'許可を広げる',deny:'断る'}[option.kind]);badge.className='badge';item.append(badge);options.append(item);
 }container.append(node('p',permission.question),options,node('p','ここで押すと、その番号を pane に送ります'),message);update();delay();}
 render();return {invalidate(text){stale=true;entry.message=text;update();},destroy(){destroyed=true;clock.clearTimeout(timer);}};
}
