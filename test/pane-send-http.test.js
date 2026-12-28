import {waitUntil} from './answer-helpers.js';
import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';import {request} from 'node:http';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createApp} from '../src/server/app.js';import {createPaneSendLedger} from '../src/io/pane-send-ledger.js';import {paneSendView,paneSendToken} from '../src/answer/pane-send.js';import {paneSendText} from '../public/pane-send-text.js';
const token='b'.repeat(64),agent={name:'DEMO-101',pane_id:'wD1:p1',workspace_id:'wD1',terminal_id:'term_demo',agent:'claude',agent_status:'idle',agent_session:'session-demo'};
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'pane-http-'));t.after(()=>rm(root,{recursive:true,force:true}));let ledger=await createPaneSendLedger({directory:root});
 const ask={number:1,file:'1.md',form:'question',choices:[{id:1,text:'はい',recommended:false},{id:2,text:'いいえ',recommended:false}],protocol:2,state:'waiting',openId:'11111111-1111-4111-8111-111111111111',paneOnly:true,rewritten:false,answered:false};
 const config={enabled:true,ledgerReady:true,row:{id:'DEMO-101',workspace:'wD1',ledgerStateRaw:'作業中'},state:{structureTrusted:true,workspace:'wD1',phase:'稼働',lead:{pane:agent.pane_id}},lead:agent.agent_session,herdr:{ok:true,agents:[agent]},record:{open:{session:agent.agent_session}},taskId:'DEMO-101',ask};
 const calls=[],logs=[];let fresh={...agent},result={ok:true,moved:true},hold;
 const answers={enabled:true,token,paneSends:ledger,submit:()=>{throw Error('pane-send must not save an answer');}};const questions=[ask];
 const server=createApp({answers,log:line=>logs.push(line),readBoard:async()=>({drafts:[],columns:[{cards:[{kind:'task',id:'DEMO-101',workspace:{id:'wD1'},asks:questions.map(q=>({...q,paneSend:paneSendView({...config,ask:q,attempt:ledger.entries().get(`DEMO-101:${q.number}:${q.openId}`)})}))}]}],turns:questions.map(q=>({key:`ask:DEMO-101:${q.file}`,leadPaneId:agent.pane_id}))}),herdr:{list:async()=>{calls.push('list');if(hold)await hold;return {ok:true,stdout:JSON.stringify({result:{agents:Array.isArray(fresh)?fresh:[fresh]}})};},prompt:async()=>{calls.push('prompt');return result;}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}`;
 const view=paneSendView(config),body={taskId:'DEMO-101',ask:1,token:view.token,choice:1,note:'',text:paneSendText({...ask,choice:1,note:''})};
 return {body,ask,config,calls,answers,url,root,logs,questions,post:(patch={},headers={})=>fetch(url+'/api/pane-send',{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token,...headers},body:JSON.stringify({...body,...patch})}),fresh:value=>{fresh=Array.isArray(value)?value:{...agent,...value};},result:value=>{result=value;},hold:value=>{hold=value;},restart:async()=>{ledger=await createPaneSendLedger({directory:root});answers.paneSends=ledger;}};
}
test('送信後・文面変更・再起動でも同じ問いに一回、一覧を先に読む',async t=>{const f=await fixture(t);let r=await f.post();assert.equal(r.status,200);assert.equal((await r.json()).sent,true);assert.deepEqual(f.calls,['list','prompt','list']);r=await f.post();assert.equal((await r.json()).reason,'already_sent');await f.restart();r=await f.post({note:'変更'});assert.equal((await r.json()).reason,'already_sent');assert.equal(f.calls.filter(x=>x==='prompt').length,1);});
for(const result of [{ok:false,sent:null,code:'unknown'},{ok:false,sent:false,code:'agent_blocked'}])test('結果と再試行 '+result.sent,async t=>{const f=await fixture(t);f.result(result);const r=await f.post();assert.equal(r.status,result.sent===null?502:409);await f.post();assert.equal(f.calls.filter(x=>x==='prompt').length,result.sent===null?1:2);});
for(const [name,patch] of [['sessionなし',{agent_session:undefined}],['session違い',{agent_session:'other'}],['pane違い',{pane_id:'wD1:p2'}],['terminal違い',{terminal_id:'other'}],['busy',{agent_status:'working'}]])test('最新一覧で拒否 '+name,async t=>{const f=await fixture(t);f.fresh(patch);assert.equal((await f.post()).status,409);assert.ok(!f.calls.includes('prompt'));});
for(const patch of [{token:'c'.repeat(64)},{text:'違う文'},{taskId:'cos'},{ask:0},{note:3}])test('要求を拒否 '+JSON.stringify(patch),async t=>{const f=await fixture(t);assert.ok([400,404,409].includes((await f.post(patch)).status));assert.ok(!f.calls.includes('prompt'));});
for(const headers of [{Origin:''},{'Sec-Fetch-Site':'cross-site'},{'Content-Type':'text/plain'},{'X-CoS-Board-Token':''}])test('ガード '+JSON.stringify(headers),async t=>{const f=await fixture(t);assert.ok([400,403].includes((await f.post({},headers)).status));assert.deepEqual(f.calls,[]);});
test('await の前に予約し並行要求を拒否',async t=>{const f=await fixture(t);let release;f.hold(new Promise(r=>release=r));const first=f.post();await waitUntil(()=>f.calls.length,{timeoutMs:1000});const second=await f.post();assert.equal(second.status,409);assert.equal((await second.json()).reason,'sending');f.hold(null);release();assert.equal((await first).status,200);assert.equal(f.calls.filter(x=>x==='prompt').length,1);});

test('HTTP応答を受け取らず切断しても次はalready_sent',async t=>{
 const f=await fixture(t);await new Promise((resolve,reject)=>{const req=request(f.url+'/api/pane-send',{method:'POST',headers:{Origin:f.url,'Content-Type':'application/json','X-CoS-Board-Token':token}},res=>{res.destroy();resolve();});req.on('error',reject);req.end(JSON.stringify(f.body));});
 const retry=await f.post();assert.equal((await retry.json()).reason,'already_sent');assert.equal(f.calls.filter(c=>c==='prompt').length,1);
});
test('同じpaneの別の問いも予約中は拒否する',async t=>{
 const f=await fixture(t);const q={...f.ask,number:2,file:'2.md',openId:'22222222-2222-4222-8222-222222222222'};f.questions.push(q);
 let release;f.hold(new Promise(r=>release=r));const first=f.post();await waitUntil(()=>f.calls.length,{timeoutMs:1000});const response=await f.post({ask:2,token:paneSendView({...f.config,ask:q}).token,text:paneSendText({...q,choice:1,note:''})});assert.equal((await response.json()).reason,'sending');f.hold(null);release();await first;assert.equal(f.calls.filter(c=>c==='prompt').length,1);
});
for(const [name,agents] of [['重複',[agent,agent]],['workspace',[{...agent,workspace_id:'wOther'}]],['非claude',[{...agent,agent:'codex'}]]])test('宛先を再検証 '+name,async t=>{const f=await fixture(t);f.fresh(agents);assert.equal((await f.post()).status,409);assert.ok(!f.calls.includes('prompt'));});
test('settle失敗でも受理済みと返し、次はunknownとして拒否',async t=>{const f=await fixture(t);f.answers.paneSends.settle=async()=>{};const r=await f.post();assert.equal(r.status,200);const retry=await f.post();assert.equal((await retry.json()).reason,'send_unknown');assert.equal(f.calls.filter(c=>c==='prompt').length,1);});
test('ログには入力本文を含めず、answerの保存も呼ばない',async t=>{const f=await fixture(t);const note='作った非公開の言葉';await f.post({note,text:paneSendText({...f.ask,choice:1,note})});assert.equal(f.logs.length,1);assert.doesNotMatch(f.logs[0],/作った|への答え|選択:/);assert.match(f.logs[0],/pane-send DEMO-101 1 wD1:p1 [a-f0-9]{8} moved$/);});
for(const headers of [{Origin:'http://example.test'},{'Sec-Fetch-Site':'same-site'},{'X-CoS-Board-Token':'wrong'}])test('追加ガード '+JSON.stringify(headers),async t=>{const f=await fixture(t);assert.equal((await f.post({},headers)).status,403);assert.deepEqual(f.calls,[]);});
test('offなら送信入口を閉じる',async t=>{const f=await fixture(t);f.answers.enabled=false;assert.equal((await f.post()).status,404);assert.deepEqual(f.calls,[]);});
test('展開後の上限超過はclaimもpromptもせず400',async t=>{const f=await fixture(t),note='a\n'.repeat(1000);assert.equal((await f.post({note,text:paneSendText({...f.ask,choice:null,note}),choice:null})).status,400);assert.equal(f.answers.paneSends.entries().size,0);assert.ok(!f.calls.includes('prompt'));});

for(const [name,change] of [
 ['disabled',f=>{f.config.ledgerReady=false;}],['sessionなし',f=>{f.config.herdr={ok:true,agents:[{...agent,agent_session:undefined}]};}],['session古い',f=>{f.config.record={open:{session:'old'}};}],['本文変更',f=>{f.ask.rewritten=true;}],['未公開',f=>{f.ask.protocol=1;}],['記録破損',f=>{f.ask.error='破損';}],['回答済み',f=>{f.ask.answered=true;}],['古い問い',f=>{f.ask.stale=true;}],['旧回答',f=>{f.config.mixedProtocol=true;}],
])test('snapshot の拒否で prompt は呼ばない '+name,async t=>{const f=await fixture(t);change(f);assert.equal((await f.post()).status,409);assert.ok(!f.calls.includes('prompt'));});
test('pane-send は .cos 内の内容・更新時刻を変えない',async t=>{
 const f=await fixture(t),{mkdir,writeFile,readFile,stat}=await import('node:fs/promises');const path=join(f.root,'.cos');await mkdir(path);const sentinel=join(path,'record');await writeFile(sentinel,'fixture');const before={text:await readFile(sentinel,'utf8'),mtime:(await stat(sentinel)).mtimeMs};await f.post();assert.deepEqual({text:await readFile(sentinel,'utf8'),mtime:(await stat(sentinel)).mtimeMs},before);
});
test('別paneは予約中でも独立して送信する',async t=>{
 const {paneSendRequest}=await import('../src/server/pane-send.js'),{Readable}=await import('node:stream');const root=await mkdtemp(join(tmpdir(),'pane-concurrent-'));t.after(()=>rm(root,{recursive:true,force:true}));const ledger=await createPaneSendLedger({directory:root}),sending=new Set();let firstEntered,release;const entered=new Promise(r=>firstEntered=r),hold=new Promise(r=>release=r);let prompts=0;
 const invoke=async(number,paneId)=>{
  const openId=number===1?'11111111-1111-4111-8111-111111111111':'22222222-2222-4222-8222-222222222222',target={...agent,pane_id:paneId};
  const view={sendable:true,attempt:null,paneId,workspaceId:'wD1',terminalId:target.terminal_id,token:paneSendToken({taskId:'DEMO-101',number,openId,paneId,workspaceId:'wD1',terminalId:target.terminal_id,session:target.agent_session})};
  const ask={number,file:`${number}.md`,openId,choices:[],form:'question',paneSend:view};const body={taskId:'DEMO-101',ask:number,token:view.token,choice:null,note:'言葉',text:paneSendText({...ask,choice:null,note:'言葉'})};
  const req=Readable.from([Buffer.from(JSON.stringify(body))]);req.headers={origin:'http://localhost:1','content-type':'application/json','x-cos-board-token':token};const res={};let listed=0;
  await paneSendRequest({req,res,access:{via:'local',origins:['http://localhost:1']},permissions:{paneSend:true},answers:{enabled:true,token,paneSends:ledger},sending,now:Date.now,log:()=>{},invalidate:()=>{},send:(res,status,body)=>Object.assign(res,{status,body}),refresh:async()=>({drafts:[],columns:[{cards:[{kind:'task',id:'DEMO-101',asks:[ask]}]}],turns:[{key:`ask:DEMO-101:${ask.file}`,leadPaneId:paneId}]}),herdr:{list:async()=>{if(number===1&&listed++===0){firstEntered();await hold;}return {ok:true,stdout:JSON.stringify({result:{agents:[target]}})};},prompt:async()=>{prompts++;return {ok:true,moved:true};}}});return res;
 };
 const first=invoke(1,'wD1:p1');await entered;const second=await invoke(2,'wD1:p2');assert.equal(second.status,200);release();assert.equal((await first).status,200);assert.equal(prompts,2);assert.equal(sending.size,0);
});
test('agent行の読み飛ばしで同名の主担当が隠れ得る回は入力を送らない',async t=>{
 const f=await fixture(t);f.fresh([agent,{workspace_id:'wD1',name:'DEMO-101'}]);const response=await f.post();assert.equal(response.status,502);assert.equal((await response.json()).code,'herdr_failed');assert.equal(f.calls.includes('prompt'),false);
});

import {createPaneSendQueue} from '../src/io/pane-send-queue.js';
import {createPermissionSends} from '../src/answer/permission-send.js';
import {httpFixture} from './one-tap-helpers.js';
async function queueFixture(t,options={}){
 const root=await mkdtemp(join(tmpdir(),'pane-delivery-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const now=()=>state.time,open=()=>createPaneSendQueue({directory:join(root,'queue'),now});
 const state={time:Date.now(),reads:0,lists:0,prompts:[],notifications:[],status:'working',ok:true,session:agent.agent_session};
 const answers={paneQueue:await open(),paneSends:await createPaneSendLedger({directory:join(root,'ledger')}),permissionSends:createPermissionSends()};
 const questions=[1,2].map(number=>({number,file:number+'.md',protocol:2,state:'waiting',form:'question',choices:[],paneOnly:true,openId:String(number)+'1111111-1111-4111-8111-111111111111'}));
 const view=ask=>paneSendView({enabled:true,ledgerReady:true,taskId:agent.name,row:{id:agent.name,workspace:'wD1',ledgerStateRaw:'作業中'},state:{structureTrusted:state.trusted??true,workspace:'wD1',phase:'稼働',lead:{pane:agent.pane_id}},lead:agent.agent_session,herdr:{ok:true,agents:[agent]},record:state.record??{open:{session:agent.agent_session}},ask,paneQueue:answers.paneQueue.entries()});
 const herdr={
  async list(){state.lists++;await state.listHold;return {ok:!state.failed,stdout:JSON.stringify({result:{agents:[{...agent,...state.destination,agent_status:state.status,agent_session:state.session}]}})};},
  async prompt(id,text){state.prompts.push(text);await state.hold;return state.result??{ok:true,moved:true};},
  async notify(args){state.notifications.push(args);return {ok:!state.notifyFailed};},
  async read(){state.reading=true;await state.hold;throw Error();}
 };
 const f=await httpFixture(t,{answers,now,herdr,paneQueueIntervalMs:60000,...options,readBoard:async()=>{
  state.reads++;
  return {ledger:{ok:state.ok},columns:[{cards:[{kind:'task',id:agent.name,askError:state.askError,asks:state.missing?[]:questions.map(ask=>({...ask,paneSend:view(ask)}))}]}],
   turns:[...questions.map(q=>({key:'ask:DEMO-101:'+q.file,leadPaneId:agent.pane_id})),{key:'pane:wD1:p1',permissionSend:{sendable:true,token},permission:{options:[{number:1}]}}]};
 }});
 const target=(ask=1)=>({taskId:agent.name,ask,token:view(questions[ask-1]).token});
 const note='非公開の言葉';
 const reserve=(ask=1)=>f.post('/api/pane-send',{...target(ask),choice:null,note,text:paneSendText({number:ask,choice:null,note})});
 let lastId;
 const cancel=()=>{
  lastId=[...answers.paneQueue.entries().values()].find(e=>e.ask===1)?.queueId??lastId;
  return f.post('/api/pane-send-cancel',{...target(),queueId:lastId});
 };
 const tick=async(n=1)=>{while(n--)await f.server.paneQueueTick();};
 return {...f,otherLedger:()=>createPaneSendLedger({directory:join(root,'ledger')}),target,state,questions,reserve,cancel,tick,entries:()=>answers.paneQueue.entries(),async restart(){await answers.paneQueue.close();f.answers.paneQueue=answers.paneQueue=await open();}};
}
for(const status of ['working','blocked'])test('予約受付・重複拒否・秘密保持 '+status,async t=>{
 const f=await queueFixture(t);f.state.status=status;
 const r=await f.reserve();assert.equal(r.status,202);assert.equal(r.json().queued,true);
 assert.equal(Date.parse(r.json().expiresAt)-f.state.time,86400000);
 assert.equal((await f.reserve()).json().reason,'already_queued');
 const board=(await f.send('/api/board')).json();
 assert.ok(board.columns[0].cards[0].asks[0].paneSend.queued);
 assert.doesNotMatch(JSON.stringify(board)+f.logs.join(''),/非公開|への答え|textSha256/);
 assert.equal(f.state.prompts.length,0);
});
test('unknown は予約不可、同じ key の古い token は置換',async t=>{
 const f=await queueFixture(t);f.state.status='unknown';assert.equal((await f.reserve()).status,409);
 f.state.status='working';await f.reserve();
 const [[key,e]]=f.entries();await f.answers.paneQueue.remove(key);await f.answers.paneQueue.add({...e,token});
 assert.equal((await f.reserve()).status,202);assert.notEqual(f.entries().get(key).token,token);
});
test('巡回は一覧だけを読み、連続 idle/done から古い順に一件ずつ届ける',async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();s.time++;await f.reserve(2);
 s.reads=s.lists=0;
 for(const status of ['working','idle','blocked','idle','unknown','done']){s.status=status;await f.tick();}
 assert.equal(s.lists,6);assert.equal(s.reads,0);assert.equal(s.prompts.length,0);
 await f.tick();assert.equal(s.prompts.length,1);assert.match(s.prompts[0],/ask\/1/);assert.equal(f.entries().size,1);
 await f.tick(3);assert.equal(s.prompts.length,2);assert.equal(f.entries().size,0);
 assert.equal([...f.answers.paneSends.entries().values()][0].state,'sent');assert.match(f.logs.at(-1),/moved queued$/);
});
for(const change of ['answered','openId','rewritten','session'])test('先の配達中に変わった問いを外して通知 '+change,async t=>{
 const f=await queueFixture(t,{notify:'herdr-silent'}),s=f.state;await f.reserve();s.time++;await f.reserve(2);
 s.status='idle';const hold=Promise.withResolvers();s.hold=hold.promise;
 const delivery=f.tick(2);await waitUntil(()=>s.prompts.length);
 if(change==='session')s.session='new';else f.questions[1][change]=change==='openId'?f.questions[0].openId:true;
 s.notifyFailed=true;hold.resolve();await delivery;await f.tick(3);
 assert.equal(s.prompts.length,1);assert.equal(f.entries().size,0);assert.equal(s.notifications.length,1);
 assert.equal(s.notifications[0].sound,'none');assert.match(f.logs.join(''),/notify/);
});
for(const failure of ['agent_blocked','agent_not_ready','ledger'])test('一時失敗で約1分待つ '+failure,async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();s.status='idle';
 s.ok=failure!=='ledger';s.result={ok:false,sent:false,code:failure};await f.tick(2);
 assert.equal(s.prompts.length,s.ok?1:0);assert.equal(f.entries().size,1);assert.equal(f.answers.paneSends.entries().size,0);
 const reads=s.reads;s.ok=true;s.result=null;s.time+=59999;await f.tick(12);assert.equal(s.reads,reads);s.time++;
 await f.tick();assert.equal(f.entries().size,0);
});
test('許可送信が排他中は配達も取り消しもできない',async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();s.status='idle';
 const hold=Promise.withResolvers();s.hold=hold.promise;
 const pending=f.post('/api/permission-send',{paneId:agent.pane_id,number:1,token});
 try{await waitUntil(()=>s.reading);await f.tick(3);assert.equal(s.prompts.length,0);assert.equal((await f.cancel()).json().reason,'sending');}
 finally{hold.resolve();await pending;}
 await f.tick();assert.equal(s.prompts.length,1);
});
test('配達中は取り消せない。結果不明は通知して再送しない',async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();s.status='idle';s.result={ok:false,sent:null};
 const hold=Promise.withResolvers();s.hold=hold.promise;const pending=f.tick(2);
 try{await waitUntil(()=>s.prompts.length);assert.equal((await f.cancel()).status,409);}
 finally{hold.resolve();await pending;}
 await f.tick(3);assert.equal(s.notifications.length,1);assert.equal(s.prompts.length,1);assert.equal(f.entries().size,0);
 assert.equal([...f.answers.paneSends.entries().values()][0].state,'unknown');
});
test('取り消し失敗は見えるまま停止し、再度取り消せる',async t=>{
 const f=await queueFixture(t),q=f.answers.paneQueue;await f.reserve();const remove=q.remove;
 q.remove=async()=>{throw Error();};assert.equal((await f.cancel()).status,500);q.remove=remove;
 const board=(await f.send('/api/board')).json();assert.ok(board.columns[0].cards[0].asks[0].paneSend.queued);
 f.state.status='idle';await f.tick(3);assert.equal(f.state.prompts.length,0);
 assert.equal((await f.cancel()).json().cancelled,true);assert.equal((await f.cancel()).json().reason,'not_queued');
 await f.tick(3);assert.equal(f.state.prompts.length,0);
});
test('一覧を取れなくても期限切れを先に消す',async t=>{
 const f=await queueFixture(t);await f.reserve();f.state.time+=86400000;f.state.failed=true;
 await f.tick();assert.equal(f.entries().size,0);assert.equal(f.state.lists,1);assert.equal(f.state.notifications.length,1);
});
test('再起動しても未配達だけを届け、unknown は消す',async t=>{
 const f=await queueFixture(t);await f.reserve();await f.reserve(2);
 const {taskId,ask,openId,paneId,textSha256,at}=[...f.entries().values()][0];
 await f.answers.paneSends.claim({taskId,ask,openId,paneId,textSha256,at,workspaceId:'wD1'});await f.restart();f.state.time+=30001;f.state.status='idle';await f.tick(3);
 assert.equal(f.state.prompts.length,1);assert.match(f.state.prompts[0],/ask\/2/);assert.equal(f.entries().size,0);
});
test('予約後は画面を閉じても自動巡回で届ける',async t=>{
 const f=await queueFixture(t,{paneQueueIntervalMs:10});await f.reserve();f.state.status='idle';
 await waitUntil(()=>f.state.prompts.length===1&&f.entries().size===0);
});

test('同じ時刻に取り消して同じ文を再予約しても idle は数え直す',async t=>{
 const f=await queueFixture(t),s=f.state;
 await f.reserve();s.status='idle';await f.tick();
 await f.cancel();s.status='working';await f.reserve();s.status='idle';await f.tick();
 assert.equal(s.prompts.length,0);await f.tick();assert.equal(s.prompts.length,1);
});
test('失効の削除に失敗しても再配達せず、通知は一度だけ',async t=>{
 const f=await queueFixture(t),q=f.answers.paneQueue,remove=q.remove;
 await f.reserve();f.state.status='idle';f.questions[0].rewritten=true;
 q.remove=async()=>{throw Error();};await f.tick(3);
 f.questions[0].rewritten=false;q.remove=remove;await f.tick(3);
 assert.equal(f.entries().size,0);assert.equal(f.state.notifications.length,1);assert.equal(f.state.prompts.length,0);
});
test('一覧の連続失敗は一度だけ記録し、復旧後の再発は記録する',async t=>{
 const f=await queueFixture(t);await f.reserve();f.logs.length=0;
 f.state.failed=true;await f.tick(3);assert.equal(f.logs.length,1);
 f.state.failed=false;await f.tick();f.state.failed=true;await f.tick();assert.equal(f.logs.length,2);
});

test('claim の書き込み中に期限を迎えたら送らず解放する',async t=>{
 const f=await queueFixture(t),ledger=f.answers.paneSends,claim=ledger.claim;
 await f.reserve();f.state.status='idle';
 ledger.claim=async args=>{const result=await claim(args);f.state.time+=86400000;return result;};
 await f.tick(2);assert.equal(f.state.prompts.length,0);assert.equal(ledger.entries().size,0);
 assert.equal(f.entries().size,0);assert.equal(f.state.notifications.length,1);
});

test('1 再予約を古い queueId で取り消せない',async t=>{
 const f=await queueFixture(t),first=(await f.reserve()).json();
 assert.equal(typeof first.queueId,'string');
 assert.equal((await f.post('/api/pane-send-cancel',f.target())).status,400);
 assert.equal((await f.cancel()).status,200);
 const next=(await f.reserve()).json();assert.notEqual(next.queueId,first.queueId);
 const stale=await f.post('/api/pane-send-cancel',{...f.target(),queueId:first.queueId});
 assert.equal(stale.status,409);assert.equal(stale.json().reason,'not_queued');
 await f.restart();assert.equal([...f.entries().values()][0].queueId,next.queueId);
});

test('2 待ちに戻る12件の後ろの13件目も届く',async t=>{
 const f=await queueFixture(t),s=f.state;
 for(let number=3;number<=13;number++)f.questions.push({...f.questions[0],number,file:number+'.md'});
 for(let i=1;i<=13;i++){s.time++;assert.equal((await f.reserve(i)).status,202);}
 s.status='idle';for(const q of f.questions.slice(0,12))q.stale=true;
 for(let i=0;i<14;i++){s.time+=5000;await f.tick();}
 assert.equal(s.prompts.length,1);assert.match(s.prompts[0],/ask\/13/);
});

for(const patch of [{trusted:false},{missing:true,askError:'読めない'},{record:{error:'読めない'}},{missing:true}])
 test('4 読み取り失敗では保留 '+JSON.stringify(patch),async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();Object.assign(s,patch,{status:'idle'});await f.tick(2);
 assert.equal(f.entries().size,1);assert.equal(s.prompts.length+s.notifications.length,0);
 for(const k of Object.keys(patch))delete s[k];s.time+=60000;await f.tick(2);assert.equal(s.prompts.length,1);
});

for(const destination of [{pane_id:'wD1:p2'},{terminal_id:'term_other'},{}])
 test('5 同じ宛先変更が2回続いたら作業中でも失効 '+JSON.stringify(destination),async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();s.destination=destination;s.session='';
 await f.tick(2);assert.equal(f.entries().size,1);
 s.session='different';await f.tick();assert.equal(f.entries().size,1);
 s.session='new';await f.tick();assert.equal(f.entries().size,1);
 await f.tick(2);assert.equal(f.entries().size,0);assert.equal(s.notifications.length,1);assert.equal(s.prompts.length,0);
});

test('6 一覧失敗をまたぐ idle は連続しない',async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();s.status='idle';await f.tick();
 s.failed=true;await f.tick();s.failed=false;await f.tick();assert.equal(s.prompts.length,0);
 await f.tick();assert.equal(s.prompts.length,1);
});

test('7 検証失敗では旧予約を維持し置換成功だけ記録',async t=>{
 const f=await queueFixture(t),q=f.answers.paneQueue;await f.reserve();
 const [[key,e]]=f.entries();await q.remove(key);await q.add({...e,token});
 f.state.status='unknown';assert.equal((await f.reserve()).status,409);assert.equal(f.entries().size,1);
 f.state.status='working';assert.equal((await f.reserve()).status,202);
 const id=f.entries().get(key).queueId;assert.notEqual(id,e.queueId);
 await f.restart();assert.equal(f.entries().get(key).queueId,id);
 assert.equal(f.logs.filter(l=>l.includes('replaced')).length,1);assert.equal(f.state.notifications.length,0);
});

for(const outcome of ['unknown','sent','released'])test('9 他サーバーの確保を再確認 '+outcome,async t=>{
 const f=await queueFixture(t),s=f.state;await f.reserve();s.status='idle';
 const [[key,{taskId,ask,openId,at}]]=f.entries(),other=await f.otherLedger();
 await other.claim({taskId,ask,openId,at});
 await f.tick(2);assert.equal(f.entries().size,1);assert.equal(s.prompts.length,0);
 if(outcome==='sent')await other.settle(key,{moved:true});
 if(outcome==='released')await other.release(key);
 s.time+=30000;await f.tick();assert.equal(f.entries().size,outcome==='sent'?0:1);
 s.time++;await f.tick(3);assert.equal(f.entries().size,0);assert.equal(s.prompts.length,outcome==='released'?1:0);
 assert.equal(s.notifications.length,outcome==='unknown'?1:0);
});

test('8 古い unknown は一度だけ通知し監査する',async t=>{
 const f=await queueFixture(t);await f.reserve();
 const [{taskId,ask,openId,at}]=f.entries().values();await f.answers.paneSends.claim({taskId,ask,openId,at});
 f.state.time+=30001;await f.restart();await f.tick(3);
 assert.equal(f.entries().size,0);assert.equal(f.state.notifications.length,1);
 assert.match(f.state.notifications[0].body,/打ち込めたか分かりません/);
 assert.equal(f.logs.filter(l=>l.includes('send_unknown')).length,1);
});

test('別の問いが壊れても検証できた問いは届ける',async t=>{
 const f=await queueFixture(t);await f.reserve();
 f.questions[1].error='読めない';f.state.askError='一部破損';f.state.status='idle';
 await f.tick(3);assert.equal(f.state.prompts.length,1);assert.equal(f.entries().size,0);
});

async function oldReservation(f){
 const q=f.answers.paneQueue;await f.reserve();
 const [[key,e]]=f.entries();await q.remove(key);await q.add({...e,token});
 return key;
}
for(const status of ['idle','working'])test('置換の保存失敗で旧予約を残す '+status,async t=>{
 const f=await queueFixture(t),key=await oldReservation(f);f.state.status=status;
 const fail=async()=>{throw Error('保存失敗');};
 if(status==='idle')f.answers.paneSends.claim=fail;
 else f.answers.paneQueue.add=fail;
 const response=await f.reserve();assert.equal(response.status,500);
 assert.equal(f.entries().get(key)?.token,token);await f.restart();
 assert.equal(f.entries().get(key)?.token,token);assert.equal(f.state.prompts.length,0);
 assert.ok(!f.logs.some(l=>l.includes('replaced')));
});

test('巡回時に別の文が送信済みなら再送せず一度だけ通知して監査する',async t=>{
 const f=await queueFixture(t);await f.reserve();
 const [[key,{taskId,ask,openId,at}]]=f.entries(),ledger=f.answers.paneSends;
 await ledger.claim({taskId,ask,openId,at,textSha256:'c'.repeat(64)});await ledger.settle(key,{moved:true});
 f.state.status='idle';await f.tick(3);
 assert.equal(f.entries().size,0);assert.equal(f.state.prompts.length,0);
 assert.equal(f.state.notifications.length,1);assert.match(f.state.notifications[0].body,/別の文が送信済みです/);
 assert.equal(f.logs.filter(l=>l.includes('sent_mismatch')).length,1);
 assert.doesNotMatch(JSON.stringify(f.state.notifications)+f.logs.join(''),/非公開/);
});

for(const action of ['予約','取り消し','置換'])test('終了中は理由付き503で断る '+action,async t=>{
 const f=await queueFixture(t);
 if(action==='取り消し')await f.reserve();
 if(action==='置換')await oldReservation(f);
 const before=f.entries();await f.answers.paneQueue.close();f.state.ok=false;
 const r=await (action==='取り消し'?f.cancel():f.reserve());
 assert.equal(r.status,503);assert.match(r.json().error,/終了/);assert.deepEqual(f.entries(),before);
});

test('一覧の取得中に終了が始まったら予約を保存しない',async t=>{
 const f=await queueFixture(t),hold=Promise.withResolvers();
 f.state.listHold=hold.promise;
 const pending=f.reserve();
 try{await waitUntil(()=>f.state.lists,{timeoutMs:1000});f.server.close();}
 finally{hold.resolve();}
 assert.equal((await pending).status,503);assert.equal(f.entries().size,0);
});

test('即時送信への置換中は台帳確保と旧予約の削除を待って終了する',async t=>{
 const f=await queueFixture(t),key=await oldReservation(f),hold=Promise.withResolvers();
 const ledger=f.answers.paneSends,claim=ledger.claim,started=Promise.withResolvers();
 ledger.claim=async input=>{started.resolve();await hold.promise;return claim(input);};
 f.state.status='idle';const pending=f.reserve();await started.promise;
 const closing=f.answers.paneQueue.close().then(()=>assert.equal(f.entries().size,0));
 try{assert.equal(f.entries().get(key)?.token,token);}
 finally{hold.resolve();}
 await closing;assert.equal((await pending).status,200);assert.equal(f.state.prompts.length,1);
});

function message(f,note,choice=null){
 const attempt=[...f.answers.paneSends.entries().values()][0];
 return {token:paneSendView({...f.config,attempt}).token,note,choice,text:paneSendText({...f.ask,note,choice})};
}
async function conflict(response,reason){
 assert.equal(response.status,409);assert.equal((await response.json()).reason,reason);
}
const prompts=f=>f.calls.filter(c=>c==='prompt').length;
test('続送 token と全文履歴',async t=>{
 const f=await fixture(t),a=message(f,'A');
 assert.equal((await f.post(a)).status,200);
 await conflict(await f.post(a),'target_changed');
 await conflict(await f.post(message(f,'A')),'same_text');
 assert.equal(prompts(f),1);
 assert.equal((await f.post(message(f,'B'))).status,200);
 assert.match(f.logs.at(-1),/moved round=2$/);
 await conflict(await f.post(message(f,'A')),'same_text');
 await f.restart();
 await conflict(await f.post(message(f,'A')),'same_text');
 assert.equal(prompts(f),2);
 assert.equal((await f.post(message(f,'',1))).status,200);
 assert.match(f.logs.at(-1),/moved round=3$/);
 await conflict(await f.post(message(f,'C')),'already_sent');
 assert.equal(prompts(f),3);
});
for(const sent of [null,false])test('続送 Herdr sent='+sent,async t=>{
 const f=await fixture(t);await f.post(message(f,'A'));f.result({ok:false,sent});
 const b=message(f,'B');
 assert.equal((await f.post(b)).status,502);f.result({ok:true,moved:true});
 if(sent===null)await conflict(await f.post(b),'send_unknown');
 else assert.equal((await f.post(b)).status,200);
 assert.equal(prompts(f),sent===null?2:3);
});
test('切断後の旧 token',async t=>{
 const f=await fixture(t),data={...f.body,...message(f,'A')};
 const req=request(f.url+'/api/pane-send',{method:'POST',headers:{Origin:f.url,'Content-Type':'application/json','X-CoS-Board-Token':token}});
 const hold=Promise.withResolvers();f.hold(hold.promise);
 req.on('error',()=>{});req.end(JSON.stringify(data));
 try{await waitUntil(()=>f.calls.length);req.destroy();}finally{hold.resolve();}
 await waitUntil(()=>f.calls.length===3);
 await conflict(await f.post(data),'target_changed');assert.equal(prompts(f),1);
});
test('続送の競合と回答済み',async t=>{
 const f=await fixture(t);await f.post(message(f,'A'));
 const hold=Promise.withResolvers(),b=message(f,'B');f.hold(hold.promise);
 const pending=f.post(b);
 try{
  await waitUntil(()=>f.calls.length>3);
  await conflict(await f.post(b),'sending');
 }finally{hold.resolve();await pending;}
 f.ask.answered=true;await conflict(await f.post(message(f,'C')),'already_answered');
 assert.equal(prompts(f),2);
});
test('続送の確保中に再起動',async t=>{
 const f=await fixture(t);await f.post(message(f,'A'));
 const b=message(f,'B'),other=await createPaneSendLedger({directory:f.root});
 const [key,e]=[...other.entries()][0];
 const {taskId,ask,openId,at}=e;
 assert.ok((await other.claim({taskId,ask,openId,at,choice:null,round:2,textSha256:'c'.repeat(64)})).created);
 await f.restart();await conflict(await f.post(b),'send_unknown');assert.equal(prompts(f),1);
 await other.release(key);
 assert.equal((await f.post(b)).status,200);
});
test('予約配達後は即時のみ',async t=>{
 const f=await fixture(t);
 const directory=await mkdtemp(join(tmpdir(),'pane-resend-queue-'));
 f.answers.paneQueue=await createPaneSendQueue({directory});
 t.after(async()=>{await f.answers.paneQueue.close();await rm(directory,{recursive:true,force:true});});
 f.fresh({agent_status:'working'});
 assert.equal((await f.post(message(f,'A'))).status,202);
 const {createPaneQueuePoller}=await import('../src/server/pane-send.js');
 const poller=createPaneQueuePoller({answers:f.answers,sending:new Set(),now:Date.now,log:()=>{},invalidate:()=>{},
  refresh:async()=>({columns:[{cards:[{kind:'task',id:agent.name,asks:[{...f.ask,paneSend:paneSendView(f.config)}]}]}],turns:[{key:'ask:DEMO-101:1.md',leadPaneId:agent.pane_id}]}),
  herdr:{list:async()=>({ok:true,stdout:JSON.stringify({result:{agents:[agent]}})}),prompt:async()=>({ok:true,moved:true})}},60000);
 t.after(()=>poller.stop());await poller.tick();await poller.tick();
 assert.equal(f.answers.paneQueue.entries().size,0);
 assert.equal([...f.answers.paneSends.entries().values()][0]?.state,'sent');
 await conflict(await f.post(message(f,'B')),'pane_busy');
 assert.equal(f.answers.paneQueue.entries().size,0);
 f.fresh({agent_status:'idle'});assert.equal((await f.post(message(f,'B'))).status,200);
});
