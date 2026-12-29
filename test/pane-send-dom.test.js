import test from 'node:test';import assert from 'node:assert/strict';import {setImmediate as tick} from 'node:timers/promises';
class Element{constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.dataset={};this.classList={add(){},toggle(){}};this.textContent='';this.value='';}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}addEventListener(k,f){this.listeners[k]=f;}removeEventListener(k){delete this.listeners[k];}setAttribute(k,v){this[k]=v;}showModal(){this.open=true;}close(){this.open=false;this.listeners.close?.();}getBoundingClientRect(){return {left:10,right:100,top:10,bottom:100};}}
const all=n=>[n,...n.children.flatMap(all)],button=(n,text)=>all(n).find(e=>e.tagName==='button'&&e.textContent===text);let serial=0;
async function fixture(t,response={status:200,body:{sent:true,moved:true}}){
 const nodes=Object.fromEntries(['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-subject','detail-title','detail-subtitle','detail-body','detail-stale','answer-form','work-run','pane-send-form'].map(k=>[k,new Element('div')]));
 globalThis.document={hidden:false,createElement:t=>new Element(t),getElementById:k=>nodes[k],querySelectorAll:()=>[],addEventListener(){}};globalThis.window={addEventListener(){},location:{hash:'#token='+'b'.repeat(64),pathname:'/'},sessionStorage:{setItem(){}},history:{replaceState(){}},getSelection:()=>({isCollapsed:true})};t.after(()=>{delete globalThis.document;delete globalThis.window;});
 const ask={number:1,file:'1.md',title:'確認',question:'選んでください',options:[],choices:[{id:1,text:'はい',recommended:false},{id:2,text:'いいえ',recommended:false}],body:'問いの全文',answered:false,paneOnly:true,canAnswer:false,openId:'open-demo',state:'waiting',paneSend:{sendable:true,token:'a'.repeat(64),paneId:'wD1:p1',workspaceId:'wD1',attempt:null}};
 const turn={key:'ask:DEMO-101:1.md',kind:'ask',taskId:'DEMO-101',askFile:'1.md',label:'DEMO-101-1',subject:'配布の件',title:'確認',summary:'確認',options:[],question:'選んでください',workspace:{id:'wD1',number:1},canFocus:false,paneOnly:true,leadPaneId:'wD1:p1'};
 const card={kind:'task',id:'DEMO-101',title:'デモ',area:'',type:'',workspace:turn.workspace,badges:[],asks:[ask],state:'あなた待ち',ledgerState:'作業中',repos:[],prs:[],panes:[{paneId:'wD1:p1',name:'DEMO-101',role:'lead',status:'idle',agent:'claude'}],canFocus:false};
 const data={canWrite:true,canPaneSend:true,settings:{answers:'on'},generatedAt:new Date().toISOString(),ledger:{ok:true},alerts:[],drafts:[],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn]};const timers=[];let time=Date.now(),posted=[];
 t.mock.method(Date,'now',()=>time);t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const id={fn,ms};timers.push(id);return id;});t.mock.method(globalThis,'clearTimeout',id=>{const i=timers.indexOf(id);if(i>=0)timers.splice(i,1);});
 t.mock.method(globalThis,'fetch',async(url,options)=>{if(url==='/api/pane-send-cancel'){
   posted.push(JSON.parse(options.body));ask.paneSend.queued=null;
   return {status:200,json:async()=>({cancelled:true,at:data.generatedAt})};
  }
  if(url==='/api/pane-send'){posted.push(JSON.parse(options.body));if(response instanceof Error)throw response;if(typeof response==='function')return response();return {status:response.status,json:async()=>response.body};}return {ok:true,json:async()=>data};});
 await import(`../public/board.js?pane-test=${serial++}`);for(let i=0;i<8;i++)await tick();
 return {nodes,ask,data,posted,ready(){time+=400;for(const x of timers.filter(x=>x.ms===400))x.fn();},async poll(){const i=timers.findIndex(x=>x.ms===1000);timers.splice(i,1)[0]?.fn();for(let j=0;j<8;j++)await tick();}};
}
for(const start of ['turns','board'])test('共有送信を '+start+' から開き直す',async t=>{
 const f=await fixture(t);button(f.nodes[start],'この pane へ送る').listeners.click({stopPropagation(){}});
 assert.equal(f.nodes['detail-subject'].textContent,'配布の件');
 const form=f.nodes['pane-send-form'];f.ready();button(form,'1. はい').listeners.click();const pre=all(form).find(n=>n.tagName==='pre');button(form,'この文を打ち込む').listeners.click();for(let i=0;i<8;i++)await tick();assert.equal(f.posted.length,1);assert.equal(f.posted[0].text,pre.textContent);assert.equal(f.posted[0].token,'a'.repeat(64));f.nodes.detail.close();await f.poll();assert.ok(!button(f.nodes.board,'この pane へ送る'));assert.ok(all(f.nodes.turns).some(n=>n.textContent.includes('打ち込みました')));button(f.nodes[start==='turns'?'board':'turns'],start==='turns'?'【DEMO-101-1】確認':'全文').listeners.click({stopPropagation(){}});assert.ok(all(f.nodes['pane-send-form']).some(n=>n.textContent.includes('打ち込みました')));assert.equal(f.posted.length,1);
});
test('通信失敗後は定期更新と再表示でも再送させない',async t=>{const f=await fixture(t,Error('network'));button(f.nodes.turns,'この pane へ送る').listeners.click({stopPropagation(){}});f.ready();const form=f.nodes['pane-send-form'];button(form,'1. はい').listeners.click();button(form,'この文を打ち込む').listeners.click();for(let i=0;i<8;i++)await tick();await f.poll();assert.equal(button(form,'この文を打ち込む').disabled,true);assert.ok(all(form).some(n=>n.textContent.includes('分かりません')));});
test('開いたあと token が変わったら旧入力を送らない',async t=>{const f=await fixture(t);button(f.nodes.turns,'この pane へ送る').listeners.click({stopPropagation(){}});f.ready();f.ask.paneSend.token='c'.repeat(64);await f.poll();assert.equal(button(f.nodes['pane-send-form'],'この文を打ち込む').disabled,true);assert.ok(all(f.nodes['pane-send-form']).some(n=>n.textContent.includes('変わりました')));});

test('tokenが一度変わったモーダルは元に戻っても再確認が必要',async t=>{
 const f=await fixture(t);button(f.nodes.turns,'この pane へ送る').listeners.click({stopPropagation(){}});f.ready();const form=f.nodes['pane-send-form'];button(form,'1. はい').listeners.click();
 f.ask.paneSend.token='c'.repeat(64);await f.poll();f.ask.paneSend.token='a'.repeat(64);await f.poll();assert.equal(button(form,'この文を打ち込む').disabled,true);
});

for(const variant of ['permission','normal','cos','unpublished','no-token'])test('対象外にはpane送信を出さない '+variant,async t=>{
 const f=await fixture(t);if(variant==='permission')f.data.turns[0].kind='permission';if(variant==='normal'||variant==='unpublished')delete f.ask.paneSend;if(variant==='cos')f.data.turns[0].taskId='cos';if(variant==='no-token'){f.data.canWrite=false;f.data.canPaneSend=false;}
 if(variant==='cos')f.data.columns[0].cards[0].id='cos';if(variant==='permission')delete f.ask.paneSend;
 await f.poll();assert.equal(button(f.nodes.turns,'この pane へ送る'),undefined);assert.equal(button(f.nodes.board,'この pane へ送る'),undefined);
});
test('送信中はEscape・閉じるフォーム・外側で閉じない',async t=>{
 let release;const f=await fixture(t,()=>new Promise(r=>release=r));button(f.nodes.turns,'この pane へ送る').listeners.click({stopPropagation(){}});f.ready();button(f.nodes['pane-send-form'],'1. はい').listeners.click();button(f.nodes['pane-send-form'],'この文を打ち込む').listeners.click();await tick();
 for(const type of ['cancel','submit']){let prevented=false;f.nodes.detail.listeners[type]({preventDefault(){prevented=true;}});assert.equal(prevented,true);}
 f.nodes.detail.listeners.pointerdown({target:f.nodes.detail,pointerId:1,clientX:0,clientY:0});f.nodes.detail.listeners.pointerup({target:f.nodes.detail,pointerId:1,clientX:0,clientY:0});assert.equal(f.nodes.detail.open,true);
 release({status:200,json:async()=>({sent:true,moved:true})});for(let i=0;i<6;i++)await tick();
});

for(const start of ['turns','board'])test('詳細からも同じ送信欄を開く: '+start,async t=>{
 const f=await fixture(t);button(f.nodes[start],start==='turns'?'全文':'【DEMO-101-1】確認').listeners.click({stopPropagation(){}});
 const form=f.nodes['pane-send-form'];assert.ok(button(form,'この文を打ち込む'));assert.ok(all(f.nodes['detail-body']).some(n=>n.textContent.includes('この画面の送る欄から打ち込みます')));
 f.ready();button(form,'1. はい').listeners.click();const text=all(form).find(n=>n.tagName==='pre').textContent;button(form,'この文を打ち込む').listeners.click();for(let i=0;i<8;i++)await tick();assert.equal(f.posted.length,1);assert.equal(f.posted[0].text,text);
});

test('予約応答を失っても一覧から取り消して再予約できる',async t=>{
 const f=await fixture(t,Error('network')),form=f.nodes['pane-send-form'];
 f.data.columns[0].cards[0].panes[0].status='working';f.ask.paneSend.queueable=true;
 await f.poll();button(f.nodes.turns,'この pane へ送る').listeners.click({stopPropagation(){}});f.ready();
 const reserve=()=>button(form,'手が空いたら届ける（予約）');
 assert.ok(reserve());assert.equal(all(form).find(n=>n.tagName==='textarea').disabled,false);
 button(form,'1. はい').listeners.click();assert.equal(reserve().disabled,false);await reserve().listeners.click();
 f.ask.paneSend.queued={at:f.data.generatedAt,queueId:'id',token:f.ask.paneSend.token};await f.poll();
 assert.ok(button(f.nodes.board,'予約中（開く）'));assert.ok(button(f.nodes.turns,'予約中（開く）'));
 await button(form,'予約を取り消す').listeners.click();await tick();
 assert.deepEqual(f.posted[1],{taskId:'DEMO-101',ask:1,token:f.ask.paneSend.token,queueId:'id'});
 await f.poll();await reserve().listeners.click();await tick();assert.equal(f.posted.length,3);
});

test('10 予約中は下書きとプレビューを隠し取り消すと戻す',async t=>{
 const f=await fixture(t,{status:202,body:{queued:true,queueId:'new',at:'2099-01-01T00:00:00.000Z'}}),form=f.nodes['pane-send-form'];
 f.data.columns[0].cards[0].panes[0].status='working';f.ask.paneSend.queueable=true;
 await f.poll();button(f.nodes.turns,'この pane へ送る').listeners.click({stopPropagation(){}});f.ready();
 const note=all(form).find(n=>n.tagName==='textarea'),preview=all(form).find(n=>n.tagName==='pre');
 note.value='下書き';note.listeners.input();button(form,'手が空いたら届ける（予約）').listeners.click();await tick();
 assert.equal(note.hidden,true);assert.equal(preview.hidden,true);
 await button(form,'予約を取り消す').listeners.click();await tick();
 assert.equal(f.posted[1].queueId,'new');assert.equal(note.hidden,false);assert.equal(note.value,'下書き');
 assert.equal(preview.hidden,false);assert.match(preview.textContent,/下書き/);
});

test('5 token が null でも予約側の token で取り消す',async t=>{
 const f=await fixture(t),view=f.ask.paneSend,token=view.token;
 view.queued={token,queueId:'old'};view.token=null;view.sendable=false;await f.poll();
 button(f.nodes.turns,'予約中（開く）').listeners.click({stopPropagation(){}});
 await button(f.nodes['pane-send-form'],'予約を取り消す').listeners.click();await tick();
 assert.deepEqual(f.posted[0],{taskId:'DEMO-101',ask:1,token,queueId:'old'});
});

test('別画面で入れ直した予約は開き直すまで取り消せない',async t=>{
 const f=await fixture(t),v=f.ask.paneSend,form=f.nodes['pane-send-form'];
 v.queued={token:v.token,queueId:'old'};await f.poll();
 const open=()=>button(f.nodes.turns,'予約中（開く）').listeners.click({stopPropagation(){}});
 open();v.queued={token:v.token,queueId:'other'};await f.poll();
 const cancel=button(form,'予約を取り消す');
 assert.equal(cancel.disabled,true);cancel.listeners.click();assert.equal(f.posted.length,0);
 assert.ok(all(form).some(n=>n.textContent.includes('予約が別の画面で入れ直されました。開き直してください')));
 f.nodes.detail.close();open();button(form,'予約を取り消す').listeners.click();await tick();
 assert.equal(f.posted[0].queueId,'other');
});

test('未予約の詳細で別画面の予約が現れても取り消せない',async t=>{
 const f=await fixture(t),v=f.ask.paneSend;
 button(f.nodes.turns,'この pane へ送る').listeners.click({stopPropagation(){}});
 v.queued={token:v.token,queueId:'other'};await f.poll();
 assert.equal(button(f.nodes['pane-send-form'],'予約を取り消す').disabled,true);
});

test('同じ詳細で取り消して再予約したら202の予約を取り消せる',async t=>{
 const f=await fixture(t,{status:202,body:{queued:true,queueId:'new',at:'2099-01-01T00:00:00Z'}});
 const form=f.nodes['pane-send-form'],view=f.ask.paneSend;
 f.data.columns[0].cards[0].panes[0].status='working';view.queueable=true;
 view.queued={token:view.token,queueId:'old'};await f.poll();
 button(f.nodes.turns,'予約中（開く）').listeners.click({stopPropagation(){}});f.ready();
 button(form,'予約を取り消す').listeners.click();await tick();await f.poll();
 button(form,'1. はい').listeners.click();button(form,'手が空いたら届ける（予約）').listeners.click();await tick();
 button(form,'予約を取り消す').listeners.click();await tick();assert.equal(f.posted[2].queueId,'new');
});

test('送信後に更新して開き直すと続送できる',async t=>{
 const f=await fixture(t),form=f.nodes['pane-send-form'];
 const open=()=>{const send=button(f.nodes.turns,'この pane へ送る');assert.ok(send);send.listeners.click({stopPropagation(){}});f.ready();};
 async function submit(text){
  const note=all(form).find(n=>n.tagName==='textarea');note.value=text;note.listeners.input();
  const send=button(form,'この文を打ち込む');assert.equal(send.disabled,false);send.listeners.click();
  for(let i=0;i<8;i++)await tick();
 }
 open();await submit('A');
 Object.assign(f.ask.paneSend,{token:'c'.repeat(64),attempt:{state:'sent',resendable:true,at:f.data.generatedAt}});
 await f.poll();assert.equal(button(form,'この文を打ち込む').disabled,true);
 f.nodes.detail.close();await f.poll();open();await submit('B');
 assert.deepEqual(f.posted.map(p=>p.token),['a'.repeat(64),'c'.repeat(64)]);
});

test('pane専用の札でも実行と送る欄を両方表示し選択肢に幅を付ける',async t=>{
 const f=await fixture(t);
 const {eligible}=await import('./work-run-fixture.js');
 const {workRunView}=await import('../src/answer/work-run.js');
 f.ask.run=workRunView(eligible());f.data.canRunWork=true;await f.poll();
 button(f.nodes.turns,'全文').listeners.click({stopPropagation(){}});
 assert.ok(button(f.nodes['work-run'],'実行する'));
 const form=f.nodes['pane-send-form'];
 assert.ok(button(form,'この文を打ち込む'));
 assert.equal(all(form).find(n=>n.className==='answer-choices').dataset.size,'short');
});
