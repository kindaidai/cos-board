import test from 'node:test';import assert from 'node:assert/strict';
const api=await import('../src/answer/pane-send.js').catch(()=>null);
export const agent={name:'DEMO-101',pane_id:'wD1:p1',workspace_id:'wD1',terminal_id:'term_demo',agent:'claude',agent_status:'idle',agent_session:'session-demo'};
export const eligible=()=>({enabled:true,ledgerReady:true,row:{id:'DEMO-101',workspace:'wD1',ledgerStateRaw:'作業中'},state:{structureTrusted:true,workspace:'wD1',phase:'稼働',lead:{pane:agent.pane_id}},lead:agent.agent_session,herdr:{ok:true,agents:[agent]},ask:{number:1,protocol:2,state:'waiting',openId:'11111111-1111-4111-8111-111111111111',paneOnly:true,stale:false,rewritten:false},record:{open:{session:agent.agent_session}},mixedProtocol:false,taskId:'DEMO-101'});
test('公開・記録・会話の条件を全て検査する',()=>{
 assert.ok(api);assert.equal(api.paneSendEligibility(eligible()).ok,true);
 for(const [code,patch] of [['disabled',{enabled:false}],['disabled',{ledgerReady:false}],['record_error',{state:{structureTrusted:false}}],['lead_missing',{herdr:{ok:true,agents:[]}}],['not_open',{ask:{...eligible().ask,protocol:1}}],['record_error',{ask:{...eligible().ask,error:'壊れた'}}],['open_stale',{record:{open:{session:'old'}}}],['mixed_protocol',{mixedProtocol:true}],['ask_changed',{ask:{...eligible().ask,rewritten:true}}],['not_waiting',{ask:{...eligible().ask,stale:true}}]])assert.equal(api.paneSendEligibility({...eligible(),...patch}).code,code);
 for(const session of [undefined,'','other'])assert.equal(api.paneSendEligibility({...eligible(),herdr:{ok:true,agents:[{...agent,agent_session:session}]}}).code,'session_unknown');
});
test('tokenの全材料を結び、履歴を表示する',()=>{
 assert.ok(api);const x={taskId:'DEMO-101',number:1,openId:'open',workspaceId:'wD1',paneId:agent.pane_id,terminalId:'term_demo',session:'session-demo'};const token=api.paneSendToken(x);assert.match(token,/^[a-f0-9]{64}$/);for(const key of Object.keys(x))assert.notEqual(api.paneSendToken({...x,[key]:String(x[key])+'2'}),token);
 const view=api.paneSendView({...eligible(),attempt:{state:'unknown',at:new Date().toISOString(),moved:null}});assert.equal(view.sendable,false);assert.equal(view.code,'send_unknown');
});

test('buildBoard が pane-only の問いだけに検証済み paneSend を付ける',async t=>{
 const {setup,question}=await import('./answer-helpers.js'),{writeFile}=await import('node:fs/promises'),{join}=await import('node:path');const {readSources}=await import('../src/io/read-sources.js'),{buildBoard}=await import('../src/judge/build-board.js'),{openAsk}=await import('../src/answer/operations.js');
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),question.replace('- 依頼:', '- 本人: pane\n- 依頼:'));await openAsk(f.args);
 await writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | wD1 |\n');await writeFile(join(f.dir,'../state.md'),'- 段階: 稼働\n- workspace: wD1\n- 主担当: 名前 DEMO-101 / pane wD1:p1 / セッションは lead\n');
 const herdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:kind==='agent'?{agents:[{...agent,agent_session:'lead-session'}]}:{workspaces:[{workspace_id:'wD1',number:1,label:'デモ'}]}})})};
 const b=buildBoard(await readSources({cosRoot:f.root,herdr}),new Date(),{answerEnabled:true,paneSends:new Map()});const ask=b.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101').asks[0];assert.equal(ask.paneSend?.sendable,true);
});

test('配布する全ての pane-send モジュールが読み込める',async()=>{
 const {readAssets}=await import('../src/io/read-sources.js');const assets=await readAssets();for(const name of ['pane-send-text.js','pane-send.js','pane-send-form.js','answer-form.js'])assert.match(assets['/'+name]?.body??'',/export /);
});

test('5 送信不能でも予約の時刻と取り消し情報だけを公開する',()=>{
 const args=eligible(),v=api.paneSendView(args);
 assert.equal(v.queueable,false);
 const queued={queueId:'22222222-2222-4222-8222-222222222222',token:v.token,at:'2026-01-01T00:00:00.000Z',expiresAt:'2026-01-02T00:00:00.000Z'};
 const entry={...queued,note:'秘密',textSha256:'hash',token:v.token};
 const paneQueue=new Map([['DEMO-101:1:'+args.ask.openId,entry]]);
 const view=()=>api.paneSendView({...args,paneQueue});
 assert.equal(view().queueable,true);assert.deepEqual(view().queued,queued);
 args.lead='other';assert.equal(view().token,null);assert.deepEqual(view().queued,queued);
});

test('続送の判定と初回 token の互換性',()=>{
 const args={...eligible(),paneQueue:new Map()},initial=api.paneSendView(args);
 assert.equal(initial.token,'b9c764339a824681356bcb8e0e684ba4b95cec5471d276446afd377ddf69bd0f');
 assert.equal(initial.round,1);
 const sent={state:'sent',moved:true,at:new Date().toISOString()};
 const view=attempt=>api.paneSendView({...args,attempt});
 const next=view({...sent,choice:null});
 assert.equal(next.sendable,true);assert.equal(next.queueable,false);assert.equal(next.round,2);
 assert.deepEqual(next.attempt,{...sent,round:1,chose:false,resendable:true});
 assert.notEqual(next.token,initial.token);
 assert.equal(view(sent).attempt.chose,null);
 for(const patch of [{},{choice:1},{choice:null,moved:false},{choice:null,round:9999}])
  assert.equal(view({...sent,...patch}).code,'already_sent');
 assert.equal(view({...sent,choice:null,state:'unknown'}).code,'send_unknown');
});
test('続送の契約',async()=>{
 const {validateBoard,COLUMNS}=await import('../src/contract.js');
 const at='2026-01-01T00:00:00.000Z',args=eligible();
 const paneSend={...api.paneSendView(args),round:2,attempt:{state:'sent',at,moved:true,chose:false,round:1,resendable:true}};
 const ask={...args.ask,subject:null,paneSend,needsMac:false,deadline:null,choices:[],answer:null,canAnswer:false,answerBlocked:null,file:'1.md',answered:false,title:'題',question:'問い',options:[],request:null,since:null,body:'全文',error:null};
 const board={generatedAt:at,refreshSeconds:1,ledger:{ok:true,lastSync:null,limit:8,activeCount:0},herdr:{ok:true},cosAsks:{asks:[ask],error:null,needsCheck:null,waiter:{alive:false}},turns:[],cos:null,alerts:[],drafts:[],columns:COLUMNS.map(([key,title])=>({key,title,available:true,cards:[]}))};
 assert.deepEqual(validateBoard(board),[]);
 for(const obj of [paneSend,paneSend.attempt]){
  const n=obj.round;obj.round=0;assert.ok(validateBoard(board).length);obj.round=n;
 }
 for(const [target,key,bad] of [[paneSend.attempt,'state','unknown'],[paneSend.attempt,'chose',true],[paneSend.attempt,'moved',false],
  [paneSend.attempt,'round',99999],[paneSend,'round',1],[paneSend,'queueable',true]]){
  const old=target[key];target[key]=bad;assert.ok(validateBoard(board).length,key);target[key]=old;
 }
 assert.deepEqual(validateBoard(board),[]);
 paneSend.attempt.resendable=false;assert.ok(validateBoard(board).length);
});
