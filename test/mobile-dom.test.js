import test from 'node:test';import assert from 'node:assert/strict';import {setImmediate as tick} from 'node:timers/promises';
class Element {
  constructor(tag){this.tagName=tag;this.parentNode=null;this.children=[];this.listeners={};this.dataset={};this.classList={add(){},toggle(){}};this.textContent='';this.value='';this.hidden=false;}
  append(...nodes){for(const node of nodes){if(node.parentNode)node.parentNode.children=node.parentNode.children.filter(child=>child!==node);node.parentNode=this;this.children.push(node);}}replaceChildren(...nodes){this.children=nodes;this.textContent='';}addEventListener(k,fn){this.listeners[k]=fn;}removeEventListener(k){delete this.listeners[k];}setAttribute(k,v){this[k]=v;}focus(){document.activeElement=this;}scrollIntoView(options){this.scroll=options;}showModal(){this.open=true;}close(){this.open=false;this.listeners.close?.();}getBoundingClientRect(){return {left:0,right:300,top:0,bottom:500};}
}
const all=n=>[n,...n.children.flatMap(all)],button=(n,label)=>all(n).find(n=>n.tagName==='button'&&n.textContent===label);
let serial=0;
async function fixture(t,{via='remote',canOperateMac=false,canPaneSend=false,width=1000}={}){
  const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale','detail-ticket','answer-form','pane-send-form','permission-actions','pair','pair-form','pair-code','pair-error','mac-operation-help','detail-header','detail-rail','work-run','answer-actions'];
  const nodes=Object.fromEntries(ids.map(id=>[id,new Element('div')])),listeners={},windowListeners={};
  nodes['answer-actions'].className='answer-actions';nodes['answer-actions'].hidden=true;
  nodes.detail.append(...['detail-header','detail-subtitle','detail-stale','detail-body','detail-ticket','detail-rail','answer-actions'].map(id=>nodes[id]));
  nodes['detail-rail'].append(...['permission-actions','work-run','pane-send-form','answer-form'].map(id=>nodes[id]));
  const doc={hidden:false,title:'CoS ボード',createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[],addEventListener(k,fn){listeners[k]=fn;}};
  let currentWidth=width;const mediaListeners={};
  const media={get matches(){return currentWidth<=700;},addEventListener(kind,fn){mediaListeners[kind]=fn;}};
  globalThis.document=doc;globalThis.window={matchMedia:()=>media,location:{hostname:via==='remote'?'board.example.ts.net':'localhost',hash:'#token='+'b'.repeat(64)},sessionStorage:{setItem(){},getItem(){return 'b'.repeat(64);}},history:{replaceState(){}},getSelection:()=>({isCollapsed:true}),addEventListener(k,fn){windowListeners[k]=fn;}};
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  const ask={number:1,file:'1.md',title:'確認',question:'選んでください',options:[],choices:[{id:1,text:'はい',recommended:false},{id:2,text:'いいえ',recommended:false}],body:'非公開の本文',answered:false,canAnswer:true,openId:'open-demo',paneSend:{sendable:true,token:'a'.repeat(64),paneId:'wD1:p1',attempt:null}};
  const turn={key:'ask:DEMO-101:1.md',kind:'ask',taskId:'DEMO-101',askFile:'1.md',title:'確認',summary:'確認',options:[],question:'選んでください',workspace:{id:'wD1',number:1},canFocus:true,canAnswer:true};
  const card={kind:'task',id:'DEMO-101',title:'デモ',workspace:turn.workspace,badges:[],asks:[ask],state:'あなた待ち',ledgerState:'作業中',repos:[],prs:[],panes:[{paneId:'wD1:p1',name:'DEMO-101',role:'lead',status:'idle',agent:'claude'}],canFocus:true,canClose:true,waiter:{alive:true}};
  let data={generatedAt:new Date().toISOString(),ledger:{ok:true},alerts:[{level:'warn',message:'非公開の帯'}],drafts:[{...card,id:'DEMO-102'}],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn],cos:{workspaceId:'wD1',paneId:'wD1:p1'},canWrite:true,canPaneSend,canOperateMac,settings:{answers:'on',via}};
  let unregistered=false,pairFails=false,heldWrite=null,heldPoll=null;const requests=[],timers=[];let now=Date.now();t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const item={fn,ms};timers.push(item);return item;});t.mock.method(globalThis,'clearTimeout',item=>{const i=timers.indexOf(item);if(i>=0)timers.splice(i,1);});
  t.mock.method(globalThis,'fetch',async(path,options={})=>{
    requests.push({path,options});if(path==='/api/pair'){if(pairFails)return {status:403,ok:false,json:async()=>({error:'<img src=x onerror=alert(1)>'})};unregistered=false;return {status:204,ok:true};}
    if(path==='/api/answer'&&heldWrite)return new Promise(resolve=>{heldWrite.resolve=resolve;});
    if(path==='/api/board'&&heldPoll&&!heldPoll.resolve)return new Promise(resolve=>{heldPoll.resolve=resolve;});
    if(unregistered)return {status:401,ok:false,json:async()=>({code:'pair_required',error:'登録してください'})};
    if(path==='/api/board')return {status:200,ok:true,json:async()=>structuredClone(data)};
    return {status:201,ok:true,json:async()=>({})};
  });
  await import(`../public/board.js?mobile=${serial++}`);const settle=async()=>{for(let i=0;i<8;i++)await tick();};await settle();
  return {nodes,doc,data,requests,timers,listeners,windowListeners,resize(value){currentWidth=value;mediaListeners.change?.({matches:media.matches});},holdPoll(){heldPoll={};return ()=>heldPoll.resolve({status:401,ok:false,json:async()=>({code:'pair_required'})});},holdWrite(){heldWrite={};return ()=>heldWrite.resolve({status:401,ok:false,json:async()=>({code:'pair_required'})});},unregister(){unregistered=true;},failPair(){pairFails=true;},async poll(){timers.find(t=>t.ms===(via==='remote'?10000:1000))?.fn();await settle();},ready(){now+=400;timers.filter(t=>t.ms===400).forEach(t=>t.fn());},settle};
}
test('権限の無い画面に focus・close・pane-send を表示せず、remote token を送らない',async t=>{
  const f=await fixture(t);assert.ok(button(f.nodes.turns,'答える'));
  for(const n of [f.nodes.turns,f.nodes.board])assert.ok(!all(n).some(n=>n.tagName==='button'&&/場所 .*開く|CoS（|閉じる|この pane へ送る|↗/.test(n.textContent)));
  assert.ok(!all(f.nodes.turns).some(n=>n.textContent.includes('--open')));assert.equal(f.requests[0].options.headers['X-CoS-Board-Token'],undefined);
  button(f.nodes.turns,'全文').listeners.click({stopPropagation(){}});assert.ok(!all(f.nodes['detail-body']).some(n=>n.className?.includes('detail-focus')));assert.equal(f.nodes['pane-send-form'].children.length,0);
});
for(const trigger of ['poll','answer'])test(`401 ${trigger} はボード・モーダル・下書きを捨て、登録後に取得を再開`,async t=>{
  const f=await fixture(t);button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();const note=all(f.nodes['answer-form']).find(n=>n.tagName==='textarea');note.value='秘密の下書き';note.listeners.input();assert.equal(f.nodes.detail.open,true);
  f.unregister();if(trigger==='poll')await f.poll();else {button(f.nodes['answer-form'],'1. はい').listeners.click();await f.settle();}
  assert.equal(f.nodes.detail.open,false);assert.equal(f.doc.title,'CoS ボード');for(const id of ['board','turns','drafts','alerts','answer-form','pane-send-form','detail-body','detail-title','detail-subtitle','detail-ticket']){assert.equal(f.nodes[id].children.length,0,id);assert.equal(f.nodes[id].textContent,'',id);}
  assert.equal(f.nodes.pair.hidden,false);assert.ok(!f.timers.some(t=>t.ms===10000));f.windowListeners.pageshow();await f.settle();assert.ok(!f.timers.some(t=>t.ms===10000));
  f.nodes['pair-code'].value='ABCD-EFGH';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes.pair.hidden,true);assert.ok(f.timers.some(t=>t.ms===10000));
  button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});assert.equal(all(f.nodes['answer-form']).find(n=>n.tagName==='textarea').value,'');
  for(const req of f.requests)assert.equal(req.options.headers?.['X-CoS-Board-Token'],undefined);
});
test('登録失敗の error は textContent にだけ出す',async t=>{
  const f=await fixture(t);f.unregister();await f.poll();f.failPair();f.nodes['pair-code'].value='BAD';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes['pair-error'].textContent,'<img src=x onerror=alert(1)>');assert.equal(f.nodes['pair-error'].children.length,0);assert.equal(f.nodes.pair.hidden,false);
});
test('古い回答の401が遅れても、完了した新しい登録を破棄しない',async t=>{
  const f=await fixture(t),release=f.holdWrite();button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();button(f.nodes['answer-form'],'1. はい').listeners.click();await f.settle();
  f.unregister();await f.poll();f.nodes['pair-code'].value='ABCD-EFGH';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes.pair.hidden,true);
  release();await f.settle();assert.equal(f.nodes.pair.hidden,true);assert.ok(f.nodes.board.children.length>0);assert.ok(f.timers.some(t=>t.ms===10000));
});
test('中断された古いpollの401も、完了した新しい登録を破棄しない',async t=>{
  const f=await fixture(t);button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();const release=f.holdPoll();await f.poll();
  f.unregister();button(f.nodes['answer-form'],'1. はい').listeners.click();await f.settle();f.nodes['pair-code'].value='ABCD-EFGH';await f.nodes['pair-form'].listeners.submit({preventDefault(){}});await f.settle();assert.equal(f.nodes.pair.hidden,true);
  release();await f.settle();assert.equal(f.nodes.pair.hidden,true);assert.ok(f.nodes.board.children.length>0);assert.ok(f.timers.some(t=>t.ms===10000));
});

for(const canOperateMac of [false,true])test(`Mac 操作の案内は権限に従う: ${canOperateMac}`,async t=>{
  const f=await fixture(t,{canOperateMac});
  if(!canOperateMac)assert.ok(!all(f.nodes.board).some(n=>n.textContent==='開ける場所がありません'));
  assert.equal(f.nodes['mac-operation-help'].hidden,!canOperateMac);
  f.data.canOperateMac=!canOperateMac;await f.poll();
  assert.equal(f.nodes['mac-operation-help'].hidden,canOperateMac);
});
test('local で場所が無いカードには案内を残す',async t=>{
  const f=await fixture(t,{via:'local',canOperateMac:true});
  f.data.columns[0].cards[0].canFocus=false;await f.poll();
  assert.ok(all(f.nodes.board).some(n=>n.textContent==='開ける場所がありません'));
});

for(const width of [390,700,701])test(`幅${width}pxの問いモーダルは本文と回答を適切な順に表示する`,async t=>{
  const f=await fixture(t,{width});
  const order=[...f.nodes.detail.children],rail=[...f.nodes['detail-rail'].children];
  f.data.columns[0].cards[0].asks[0].body='本文\n## 選択肢\n重複';
  await f.poll();openAnswer(f);
  assert.ok(order.every((node,i)=>node===f.nodes.detail.children[i]));
  assert.equal(f.nodes.detail.children.length,order.length);
  assert.ok(rail.every((node,i)=>node===f.nodes['detail-rail'].children[i]));
  assert.equal(f.nodes['detail-rail'].children.length,rail.length);
  const body=f.nodes['detail-body'];
  assert.ok(body.children.some(n=>n.className==='markdown-content'));
  assert.ok(!all(body).some(n=>/全文を開く|重複/.test(n.textContent)));
  assert.equal(f.nodes['answer-actions'].hidden,width>700);
});
function openAnswer(f){
  button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
  f.ready();
}
test('スマホの送信帯で選択肢へ移動し、選択中の文と取り消しを切り替える',async t=>{
  const f=await fixture(t,{width:390});
  f.data.columns[0].cards[0].asks[0].question='問'.repeat(800);
  await f.poll();openAnswer(f);
  const actions=f.nodes['answer-actions'],form=f.nodes['answer-form'];
  const jump=button(actions,'選択肢へ'),cancel=button(actions,'選択を取り消す');
  const status=actions.children.find(n=>n.className==='answer-selection');
  assert.ok(button(actions,'この答えを送る')&&jump&&status);
  assert.equal(status.role,'status');
  assert.deepEqual([jump.hidden,cancel.hidden,status.hidden],[false,true,true]);
  jump.listeners.click();
  assert.deepEqual(button(form,'1. はい').scroll,{block:'start'});
  assert.equal(f.doc.activeElement,button(form,'1. はい'));
  button(form,'2. いいえ').listeners.click();
  assert.deepEqual([jump.hidden,cancel.hidden,status.hidden],[true,false,false]);
  assert.equal(status.textContent,'選択中: 2. いいえ');
  assert.ok(!f.requests.some(r=>r.path==='/api/answer'));
  cancel.focus();cancel.listeners.click();
  assert.equal(f.doc.activeElement,button(form,'2. いいえ'));
  assert.equal(jump.hidden,false);
});
test('失効時は移動を無効にして理由を幅に応じて一か所に出し、復帰時に消す',async t=>{
  const f=await fixture(t,{width:390});openAnswer(f);
  const actions=f.nodes['answer-actions'],stale=f.nodes['detail-stale'];
  const reason='この項目はもう待ちではありません';
  f.data.columns[0].cards[0].asks[0].canAnswer=false;await f.poll();
  assert.equal(button(f.nodes.detail,'選択肢へ')?.disabled,true);
  assert.equal(actions.children[0].textContent,reason);
  assert.equal(stale.textContent,'');
  f.resize(701);
  assert.equal(stale.textContent,reason);
  assert.equal(f.nodes['answer-form'].children.at(-1).textContent,'');
  f.resize(390);
  assert.equal(stale.textContent,'');
  assert.equal(actions.children[0].textContent,reason);
  f.data.columns[0].cards[0].asks[0].canAnswer=true;await f.poll();
  assert.equal(actions.children[0].textContent,'');
  assert.equal(button(actions,'選択肢へ').disabled,false);
});
test('未入力の案内が残っていても、失効後は送れない理由を表示する',async t=>{
  const f=await fixture(t,{width:390});openAnswer(f);
  const actions=f.nodes['answer-actions'];
  button(actions,'この答えを送る').listeners.click();
  assert.match(actions.children[0].textContent,/文章を入力/);
  f.data.canWrite=false;await f.poll();
  assert.equal(actions.children[0].textContent,'この項目はもう待ちではありません');
});
test('送信結果は失効より優先し、幅を変えても同じ通知を移す',async t=>{
  const f=await fixture(t,{width:701});openAnswer(f);
  const form=f.nodes['answer-form'],actions=f.nodes['answer-actions'];
  const message=form.children.at(-1);
  assert.equal(message.role,'status');
  f.resize(390);
  assert.ok(actions.children[0]===message);
  button(form,'1. はい').listeners.click();
  button(actions,'この答えを送る').listeners.click();await f.settle();
  f.data.canWrite=false;await f.poll();
  assert.match(message.textContent,/記録しました/);
  f.resize(701);
  assert.ok(form.children.at(-1)===message);
});
for(const [selected,recommended] of [[true,false],[false,true],[false,false]])test('広げた時の送信帯からのフォーカス復帰 '+[selected,recommended],async t=>{
  const f=await fixture(t,{width:390});
  f.data.columns[0].cards[0].asks[0].choices[1].recommended=recommended;
  await f.poll();openAnswer(f);
  const choices=all(f.nodes['answer-form']).find(n=>n.className==='answer-choices').children;
  if(selected)choices[1].listeners.click();
  button(f.nodes.detail,'この答えを送る').focus();f.resize(701);
  const warning=f.nodes['answer-form'].children.find(n=>n.tagName==='small');
  assert.equal(f.doc.activeElement.tagName,'small');
  assert.equal(f.doc.activeElement,warning);
  assert.equal(warning.tabindex,'-1');
});
test('選んだ選択肢にフォーカスがあるまま広げても、Enterで記録されない所へ移す',async t=>{
  const f=await fixture(t,{width:390});openAnswer(f);
  const choice=button(f.nodes['answer-form'],'2. いいえ');
  choice.focus();choice.listeners.click();f.resize(701);
  assert.equal(f.doc.activeElement.tagName,'small');
});
test('送信に失敗したあと失効したら、スマホでもエラーと失効の理由を両方出す',async t=>{
  const f=await fixture(t,{width:390});openAnswer(f);
  const actions=f.nodes['answer-actions'],inner=globalThis.fetch;
  globalThis.fetch=(path,options)=>path==='/api/answer'?Promise.reject(Error('切断')):inner(path,options);
  t.after(()=>{globalThis.fetch=inner;});
  button(f.nodes['answer-form'],'1. はい').listeners.click();
  button(actions,'この答えを送る').listeners.click();await f.settle();
  assert.match(actions.children[0].textContent,/切断/);
  f.data.canWrite=false;await f.poll();
  assert.match(actions.children[0].textContent,/切断/);
  assert.match(actions.children[0].textContent,/もう待ちではありません/);
});
test('「選択肢へ」は、主担当が動いている注意があればそこから見せる',async t=>{
  const f=await fixture(t,{width:390});f.data.columns[0].cards[0].leadWorking=true;await f.poll();openAnswer(f);
  const form=f.nodes['answer-form'],scrolled=[];
  for(const n of all(form))n.scrollIntoView=()=>scrolled.push(n.textContent);
  button(f.nodes['answer-actions'],'選択肢へ').listeners.click();
  assert.equal(scrolled.length,1);assert.match(scrolled[0],/主担当が動いています/);
  assert.equal(f.doc.activeElement,button(form,'1. はい'));
});
test('回答欄にフォーカスがあるまま狭めたら、その欄を画面に入れる',async t=>{
  const f=await fixture(t,{width:701});openAnswer(f);
  const choice=button(f.nodes['answer-form'],'2. いいえ'),scrolled=[];
  choice.isConnected=true;choice.scrollIntoView=options=>scrolled.push(options);
  f.nodes['answer-form'].contains=n=>all(f.nodes['answer-form']).includes(n);
  choice.focus();f.resize(390);
  assert.equal(f.doc.activeElement,choice);
  assert.deepEqual(scrolled,[{block:'nearest'}]);
});
for(const count of [24,25])test('題の全文は24文字を超えたらDOMに残す '+count,async t=>{
  const f=await fixture(t,{width:390}),title='🌱'.repeat(count);
  f.data.columns[0].cards[0].asks[0].title=title;await f.poll();openAnswer(f);
  const heading=()=>f.nodes['detail-body'].children.find(n=>n.tagName==='h3'&&n.className==='detail-full-title');
  assert.equal(heading()?.textContent,count>24?title:undefined);
  const before=heading();f.resize(701);assert.equal(heading(),before);
});
test('幅変更で本文の文字選択とリンクのフォーカスを切らない',async t=>{
  const f=await fixture(t,{width:701});
  f.data.columns[0].cards[0].asks[0].body='本文 [手順](https://example.com/)';
  await f.poll();openAnswer(f);
  const body=f.nodes['detail-body'],link=all(body).find(n=>n.tagName==='a');
  link.focus();
  const selection={anchorNode:link,anchorOffset:1,isCollapsed:false};
  window.getSelection=()=>selection;
  const replace=t.mock.method(body,'replaceChildren');
  f.resize(390);f.resize(701);
  assert.equal(replace.mock.callCount(),0);
  assert.equal(window.getSelection().isCollapsed,false);
  assert.ok(all(body).includes(window.getSelection().anchorNode));
  assert.ok(all(body).includes(f.doc.activeElement));
});
test('操作欄の影は開いている間だけ監視する',async t=>{
  const f=await fixture(t);openAnswer(f);
  const rail=f.nodes['detail-rail'];
  assert.ok(rail.listeners.scroll);f.nodes.detail.close();assert.equal(rail.listeners.scroll,undefined);
});
test('狭い画面の選択肢は選択状態を示し、送るまでは回答しない',async t=>{
  const f=await fixture(t,{width:390});
  const text='詳細な説明を最後まで読んでから判断できる選択肢です。'.repeat(4);
  Object.assign(f.data.columns[0].cards[0].asks[0].choices[0],{text,recommended:true});
  await f.poll();button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();
  const form=f.nodes['answer-form'],first=button(form,`1. ${text} ★`),second=button(form,'2. いいえ');
  assert.ok(first);assert.equal(first['aria-pressed'],'false');assert.ok(first.className.includes('recommended'));
  first.listeners.click();assert.equal(first['aria-pressed'],'true');assert.equal(second['aria-pressed'],'false');
  second.listeners.click();assert.equal(first['aria-pressed'],'false');assert.equal(second['aria-pressed'],'true');
  assert.ok(!f.requests.some(r=>r.path==='/api/answer'));
  const note=all(form).find(n=>n.tagName==='textarea');note.value='判断の補足';note.listeners.input();
  button(f.nodes.detail,'この答えを送る').listeners.click();await f.settle();
  const posted=f.requests.filter(r=>r.path==='/api/answer');assert.equal(posted.length,1);assert.equal(JSON.parse(posted[0].options.body).choice,2);assert.equal(JSON.parse(posted[0].options.body).note,'判断の補足');
});
test('狭い画面では選択を取り消して文章だけでも回答できる',async t=>{
  const f=await fixture(t,{width:390});button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();
  const form=f.nodes['answer-form'],choice=button(form,'1. はい');assert.ok(button(f.nodes.detail,'選択を取り消す'));choice.listeners.click();
  button(f.nodes.detail,'選択を取り消す').listeners.click();assert.equal(choice['aria-pressed'],'false');
  const note=all(form).find(n=>n.tagName==='textarea');note.value='別の回答';note.listeners.input();
  button(f.nodes.detail,'この答えを送る').listeners.click();await f.settle();
  assert.equal(JSON.parse(f.requests.find(r=>r.path==='/api/answer').options.body).choice,null);
});

test('狭い画面の作業回答でも「できない」の理由を必須にする',async t=>{
  const f=await fixture(t,{width:390});f.data.columns[0].cards[0].asks[0].form='work';await f.poll();
  button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();
  const form=f.nodes['answer-form'];button(form,'2. いいえ').listeners.click();button(f.nodes.detail,'この答えを送る').listeners.click();await f.settle();
  assert.ok(!f.requests.some(r=>r.path==='/api/answer'));
  assert.equal(f.nodes['answer-actions'].children[0].textContent,'理由を書いてから押してください');
  const note=all(form).find(n=>n.tagName==='textarea');note.value='必要な情報が足りません';note.listeners.input();
  button(f.nodes.detail,'この答えを送る').listeners.click();await f.settle();assert.equal(f.requests.filter(r=>r.path==='/api/answer').length,1);
});
test('狭い画面でも送信中は操作を無効にして二重送信を防ぐ',async t=>{
  const f=await fixture(t,{width:390}),release=f.holdWrite();button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();
  const form=f.nodes['answer-form'];button(form,'1. はい').listeners.click();
  button(f.nodes.detail,'この答えを送る').listeners.click();button(f.nodes.detail,'この答えを送る').listeners.click();await f.settle();
  assert.equal(f.requests.filter(r=>r.path==='/api/answer').length,1);
  assert.ok([...all(form),...all(f.nodes['answer-actions'])].filter(n=>['button','textarea'].includes(n.tagName)).every(n=>n.disabled));
  release();await f.settle();assert.equal(f.nodes.pair.hidden,false);
});

test('開いたまま幅を切り替えても、メモと選択を保ち表示と送信方法を切り替える',async t=>{
  const f=await fixture(t,{width:701});button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});f.ready();
  const form=f.nodes['answer-form'],body=f.nodes['detail-body'];
  const note=all(form).find(n=>n.tagName==='textarea');note.value='回転しても残すメモ';note.listeners.input();
  f.resize(390);
  assert.equal(f.nodes.detail.dataset.compactAnswer,'true');
  assert.equal(all(form).find(n=>n.tagName==='textarea'),note);
  button(form,'2. いいえ').listeners.click();assert.ok(!f.requests.some(r=>r.path==='/api/answer'));
  f.resize(701);
  assert.equal(f.nodes['answer-actions'].hidden,true);assert.equal(f.nodes['answer-actions'].children.length,0);
  assert.equal(f.nodes.detail.dataset.compactAnswer,'false');
  assert.ok(!all(body).some(n=>n.tagName==='summary'&&n.textContent==='全文を開く'));
  f.resize(390);assert.equal(button(form,'2. いいえ')['aria-pressed'],'true');assert.equal(note.value,'回転しても残すメモ');
  button(f.nodes.detail,'この答えを送る').listeners.click();await f.settle();
  const request=f.requests.find(r=>r.path==='/api/answer');assert.equal(JSON.parse(request.options.body).choice,2);assert.equal(JSON.parse(request.options.body).note,'回転しても残すメモ');
});

test('モバイルの送信欄はモーダルを閉じたときと登録失効時に消す',async t=>{
  const f=await fixture(t,{width:390}),open=()=>button(f.nodes.turns,'答える').listeners.click({stopPropagation(){}});
  open();assert.ok(button(f.nodes['answer-actions'],'この答えを送る'));
  f.nodes.detail.close();assert.equal(f.nodes['answer-actions'].hidden,true);assert.equal(f.nodes['answer-actions'].children.length,0);
  open();assert.ok(button(f.nodes['answer-actions'],'この答えを送る'));
  f.unregister();await f.poll();assert.equal(f.nodes['answer-actions'].hidden,true);assert.equal(f.nodes['answer-actions'].children.length,0);
});
