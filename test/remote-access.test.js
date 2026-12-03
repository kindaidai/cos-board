import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../src/server/access.js').catch(()=>null);
const remote={origin:'https://board.example.ts.net',logins:['user@example.com'],mode:'answer'};
test('local は中継の印を一つでも含むと拒否する',()=>{
  assert.ok(api,'access の実装が必要');
  assert.deepEqual(api.classifyRequest({headers:{host:'localhost:4270'},port:4270,remote}),{via:'local',origins:['http://127.0.0.1:4270','http://localhost:4270']});
  for(const name of ['forwarded','x-forwarded-for','x-forwarded-host','tailscale-user-login'])assert.equal(api.classifyRequest({headers:{host:'localhost:4270',[name]:''},port:4270,remote}),null);
});
test('remote のログインを完全一致で検査し、Funnel と不正な中継を local に落とさない',()=>{
  assert.ok(api);
  const headers={host:'board.example.ts.net','tailscale-user-login':'USER@EXAMPLE.COM'};
  assert.deepEqual(api.classifyRequest({headers,port:4270,remote}),{via:'remote',origins:[remote.origin]});
  for(const login of [undefined,'other@example.com','user@example.com,other@example.com',' user@example.com'])assert.equal(api.classifyRequest({headers:{...headers,'tailscale-user-login':login},port:4270,remote}),null);
  assert.equal(api.classifyRequest({headers:{...headers,'tailscale-funnel-request':''},port:4270,remote}),null);
  assert.equal(api.classifyRequest({headers,port:4270,remote:null}),null);
});
test('capabilities は経路・登録・モード・answers と local token を独立に扱う',()=>{
  assert.ok(api);
  for(const answersEnabled of [false,true])for(const localToken of [false,true])for(const registered of [false,true])for(const mode of ['view','answer']){
    const write=answersEnabled&&localToken;
    assert.deepEqual(api.capabilities({via:'local',mode,answersEnabled,localToken,registered}),{read:true,write,paneSend:write,permissionSend:write,runWork:write,operateMac:true,admin:localToken});
    assert.deepEqual(api.capabilities({via:'remote',mode,answersEnabled,localToken,registered}),{read:registered,write:registered&&answersEnabled&&mode==='answer',paneSend:false,permissionSend:false,runWork:false,operateMac:false,admin:false});
  }
});
