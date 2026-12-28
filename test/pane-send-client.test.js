import test from 'node:test';import assert from 'node:assert/strict';const api=await import('../public/pane-send.js').catch(()=>null);
const token='a'.repeat(64);const turn={kind:'ask',taskId:'DEMO-101',askFile:'1.md'};const ask={file:'1.md',paneSend:{sendable:true,token,paneId:'wD1:p1',attempt:null}};const board={canWrite:true,canPaneSend:true,drafts:[],columns:[{cards:[{id:'DEMO-101',asks:[ask],workspace:{id:'wD1',number:1},panes:[{role:'lead',status:'idle'}]}]}]};
test('共有状態は送信済み・不明・変更を保持する',()=>{assert.ok(api);const state=extra=>api.paneSendState({board,turn,...extra});assert.equal(state().kind,'ready');for(const phase of ['sending','sent','unknown'])assert.equal(state({local:{phase}}).kind,phase);assert.equal(state({openedToken:'old'}).kind,'changed');assert.equal(api.paneSendState({board:{...board,canWrite:false,canPaneSend:false},turn}).kind,'hidden');});
for(const [status,body,phase] of [[200,{sent:true,moved:true},'sent'],[409,{reason:'already_sent'},'sent'],[409,{reason:'send_unknown'},'unknown'],[409,{error:'busy'},'failed'],[403,{error:'認証できません'},'failed'],[404,{error:'問いがありません'},'failed'],[502,{sent:false},'failed'],[503,{sent:false,code:'queue_stopping'},'failed'],[500,{},'unknown'],[502,{sent:null},'unknown']])test('共有送信 '+status+phase,async()=>{assert.ok(api);const store=api.createPaneSendStore();let calls=0;const send=async()=>{calls++;return {status,body};};await api.submitPaneSend({store,token,send,body:{}});assert.equal(store.get(token).phase,phase);await api.submitPaneSend({store,token,send,body:{}});assert.equal(calls,phase==='failed'?2:1);});

test('通信例外は結果不明として固定する',async()=>{const store=api.createPaneSendStore();let calls=0;const args={store,token,body:{},send:async()=>{calls++;throw Error('network');}};await api.submitPaneSend(args);await api.submitPaneSend(args);assert.equal(store.get(token).phase,'unknown');assert.equal(calls,1);});

for(const body of [{},{sent:false},[],{sent:true,moved:'yes'}])test('不正な成功応答は結果不明 '+JSON.stringify(body),async()=>{const store=api.createPaneSendStore();await api.submitPaneSend({store,token,body:{},send:async()=>({status:200,body})});assert.equal(store.get(token).phase,'unknown');});

test('working・blocked は予約可能なときだけ入力できる',()=>{
 const b=structuredClone(board),card=b.columns[0].cards[0],view=card.asks[0].paneSend;
 const state=local=>api.paneSendState({board:b,turn,local});
 for(const status of ['working','blocked']){
  card.panes[0].status=status;
  view.queueable=false;assert.equal(state().kind,'lead-busy');
  view.queueable=true;assert.equal(state().kind,'reserve');assert.equal(state().canSubmit,true);
 }
 card.panes[0].status='unknown';assert.equal(state().kind,'lead-busy');
});

test('予約と取り消しの応答より新しい board だけを採用する',async()=>{
 const store=api.createPaneSendStore(),b=structuredClone(board),view=b.columns[0].cards[0].asks[0].paneSend;
 const state=()=>api.paneSendState({board:b,turn,local:store.get(token)});
 const at='2026-01-01T00:00:00.000Z';
 b.generatedAt=at;
 await api.submitPaneSend({store,token,send:async()=>({status:202,body:{queued:true,queueId:'id',at}})});
 assert.deepEqual(store.get(token),{phase:'queued',queueId:'id',at});
 assert.equal(state().canCancel,true);assert.equal(state().canSubmit,false);
 view.queued={at,token,queueId:'id'};
 await api.cancelPaneSend({store,token,send:async()=>({status:200,body:{cancelled:true,at}})});
 assert.equal(state().kind,'ready');
 b.generatedAt='2026-01-01T00:00:01.000Z';assert.equal(state().kind,'queued');
 await api.cancelPaneSend({store,token,send:async()=>{throw Error();}});
 assert.equal(store.get(token).phase,'queued');
 await api.cancelPaneSend({store,token,send:async()=>({status:409,body:{reason:'not_queued',error:'なし'}})});
 assert.deepEqual(store.get(token),{phase:'idle',message:'なし'});
});

test('続送案内と待機中の表示',async()=>{
 const b=structuredClone(board),card=b.columns[0].cards[0],view=card.asks[0].paneSend;
 view.attempt={state:'sent',resendable:true,at:'2026-01-01T01:23:45.000Z'};
 const state=extra=>api.paneSendState({board:b,turn,...extra});
 assert.equal(state().kind,'ready');assert.equal(state().canSubmit,true);assert.match(state().message,/10:23:45/);
 assert.equal(state({openedToken:'old',local:{phase:'sent'}}).kind,'sent');
 const store=api.createPaneSendStore();
 await api.submitPaneSend({store,token,send:async()=>({status:409,body:{reason:'same_text',error:'重複'}})});
 assert.equal(store.get(token).phase,'failed');assert.equal(state({local:store.get(token)}).message,'重複');
 for(const status of ['working','blocked']){
  card.panes[0].status=status;assert.equal(state().kind,'lead-busy');assert.match(state().message,/止まったら/);
 }
 view.attempt.resendable=false;assert.equal(state().kind,'sent');
});
