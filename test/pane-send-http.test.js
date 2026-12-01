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
  await paneSendRequest({req,res,hosts:['localhost:1'],answers:{enabled:true,token,paneSends:ledger},sending,now:Date.now,log:()=>{},invalidate:()=>{},send:(res,status,body)=>Object.assign(res,{status,body}),refresh:async()=>({drafts:[],columns:[{cards:[{kind:'task',id:'DEMO-101',asks:[ask]}]}],turns:[{key:`ask:DEMO-101:${ask.file}`,leadPaneId:paneId}]}),herdr:{list:async()=>{if(number===1&&listed++===0){firstEntered();await hold;}return {ok:true,stdout:JSON.stringify({result:{agents:[target]}})};},prompt:async()=>{prompts++;return {ok:true,moved:true};}}});return res;
 };
 const first=invoke(1,'wD1:p1');await entered;const second=await invoke(2,'wD1:p2');assert.equal(second.status,200);release();assert.equal((await first).status,200);assert.equal(prompts,2);assert.equal(sending.size,0);
});
test('agent行の読み飛ばしで同名の主担当が隠れ得る回は入力を送らない',async t=>{
 const f=await fixture(t);f.fresh([agent,{workspace_id:'wD1',name:'DEMO-101'}]);const response=await f.post();assert.equal(response.status,502);assert.equal((await response.json()).code,'herdr_failed');assert.equal(f.calls.includes('prompt'),false);
});
