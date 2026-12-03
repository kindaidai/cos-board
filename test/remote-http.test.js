import test from 'node:test';import assert from 'node:assert/strict';
import {request} from 'node:http';import {once} from 'node:events';import {mkdtemp,rm,readFile,mkdir,chmod,writeFile,symlink,unlink} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';import {gunzipSync} from 'node:zlib';
import {connect} from 'node:net';
import {createApp} from '../src/server/app.js';import {setup as setupAnswer} from './answer-helpers.js';import {openAsk,putAnswer} from '../src/answer/operations.js';
const origin='https://board.example.ts.net',token='a'.repeat(64),remote={origin,logins:['user@example.com'],mode:'answer'};
const remoteHeaders={Host:'board.example.ts.net','Tailscale-User-Login':'USER@EXAMPLE.COM'};
async function fixture(t,overrides={}){
  const directory=await mkdtemp(join(tmpdir(),'remote-http-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let time=Date.parse('2026-12-01T00:00:00Z'),reads=0;const logs=[];
  const board={generatedAt:new Date(time).toISOString(),drafts:[],columns:[],turns:[],alerts:[]};
  const options={remote,cosRoot:join(directory,'cos'),stateDir:directory,now:()=>time,log:s=>logs.push(s),herdr:{},assets:{'/':{body:'<!doctype html>',type:'text/html'}},readBoard:async()=>{reads++;return board;},answers:{enabled:true,token,submit:()=>assert.fail('意図しない回答')},...overrides};
  let server=createApp(options);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
  const port=server.address().port;
  function send(path,{via='remote',method='GET',headers={},body}={}){return new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port,path,method,agent:false,headers:{...(via==='remote'?remoteHeaders:{}),...headers}},res=>{const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{const bytes=Buffer.concat(chunks);resolve({status:res.statusCode,headers:res.headers,bytes,json:()=>JSON.parse(bytes.toString())});});});req.on('error',reject);req.end(body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body));
  });}
  const localOrigin=`http://127.0.0.1:${port}`;
  const post=(path,body={},extra={})=>send(path,{method:'POST',body,headers:{Origin:origin,'Content-Type':'application/json',...extra}});
  const admin=path=>send(path,{via:'local',method:'POST',headers:{Origin:localOrigin,'Content-Type':'application/json','X-CoS-Board-Token':token},body:{}});
  async function pair(){const code=await admin('/api/pair-code');assert.equal(code.status,200);const result=await post('/api/pair',{code:code.json().code});assert.equal(result.status,204);return result.headers['set-cookie'][0].split(';')[0];}
  async function restart(overrides={}){await new Promise(r=>server.close(r));server=createApp({...options,...overrides});server.listen(port,'127.0.0.1');await once(server,'listening');}
  return {restart,directory,port,server,options,board,logs,send,post,admin,pair,reads:()=>reads,clock:v=>{time=v;},localOrigin};
}
test('remote 無効とヘッダー無し local GET の互換性、全応答の Referrer-Policy',async t=>{
  const f=await fixture(t,{remote:null});assert.equal((await f.send('/api/board')).status,403);
  const r=await f.send('/api/board',{via:'local'});assert.equal(r.status,200);assert.equal(r.headers['referrer-policy'],'no-referrer');assert.deepEqual(r.json(),{...f.board,settings:{answers:'on',notify:'herdr',notifyPermission:'on',via:'local'},canWrite:false,canPaneSend:false,canPermissionSend:false,canRunWork:false,canOperateMac:true});
  for(const path of ['/','/missing','/api/x'])assert.equal((await f.send(path)).headers['referrer-policy'],'no-referrer');
});
test('中継・login・Funnel を厳密に拒否し、拒否理由だけを60秒に一行記録',async t=>{
  const f=await fixture(t);
  for(const name of ['x-forwarded-for','forwarded','tailscale-user-login'])assert.equal((await f.send('/api/board',{via:'local',headers:{[name]:'user@example.com'}})).status,403);
  for(const login of ['', 'other@example.com','user@example.com,other@example.com'])assert.equal((await f.send('/api/board',{headers:{'Tailscale-User-Login':login}})).status,403);
  assert.equal((await f.send('/api/board',{headers:{'Tailscale-Funnel-Request':'?1'}})).status,403);
  assert.equal(f.logs.length,3);assert.doesNotMatch(f.logs.join('\n'),/example|\?1/);f.clock(Date.parse('2026-12-01T00:01:00Z'));
  await f.send('/api/board',{via:'local',headers:{forwarded:'bad'}});assert.equal(f.logs.length,4);
});
test('未登録の API は未知の入口も401、静的ファイルは200、local pair は404',async t=>{
  const f=await fixture(t);assert.equal((await f.send('/')).status,200);
  for(const path of ['/api/board','/api/x','/api/answer','/api/pair-code']){const r=await f.send(path);assert.equal(r.status,401);assert.equal(r.json().code,'pair_required');}
  assert.equal((await f.send('/api/pair',{via:'local',method:'POST'})).status,404);
  assert.equal(f.reads(),0);
});
test('登録 cookie の全属性と、同じコードを並行して二度消費できないこと',async t=>{
  const f=await fixture(t),code=(await f.admin('/api/pair-code')).json().code;
  const results=await Promise.all([f.post('/api/pair',{code}),f.post('/api/pair',{code})]);assert.deepEqual(results.map(r=>r.status).sort(),[204,403]);
  const value=results.find(r=>r.status===204).headers['set-cookie'][0];assert.match(value,/^__Host-cos-board-browser=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
  assert.equal((await f.post('/api/pair',{code})).json().code,'pair_failed');
  const cookie=value.split(';')[0];assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).status,200);assert.equal((await f.send('/api/board',{headers:{Cookie:cookie+'; '+cookie}})).status,401);
  assert.match(f.logs.join('\n'),/ pair ok/);assert.match(f.logs.join('\n'),/ pair failed/);assert.ok(!f.logs.join('\n').includes(code));assert.ok(!f.logs.join('\n').includes(cookie));
});
test('登録コードの更新・期限切れ・5回失敗・revoke',async t=>{
  const f=await fixture(t),old=(await f.admin('/api/pair-code')).json().code,current=(await f.admin('/api/pair-code')).json().code;
  assert.equal((await f.post('/api/pair',{code:old})).status,403);assert.equal((await f.post('/api/pair',{code:current})).status,204);
  const expired=(await f.admin('/api/pair-code')).json().code;f.clock(Date.parse('2026-12-01T00:05:00Z'));assert.equal((await f.post('/api/pair',{code:expired})).status,403);
  const locked=(await f.admin('/api/pair-code')).json().code;for(let i=0;i<5;i++)assert.equal((await f.post('/api/pair',{code:'bad'})).status,403);assert.equal((await f.post('/api/pair',{code:locked})).status,403);
  const cookie=await f.pair(),pending=(await f.admin('/api/pair-code')).json().code;assert.equal((await f.admin('/api/pair-revoke')).status,204);assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).status,401);assert.equal((await f.post('/api/pair',{code:pending})).status,403);await assert.rejects(readFile(join(f.directory,`remote-browser-${f.port}.json`)),{code:'ENOENT'});assert.match(f.logs.at(-2),/ pair revoke$/);
});
test('view は回答不可、token と cookie の経路間流用不可、remote Mac 操作は常に拒否',async t=>{
  const f=await fixture(t,{remote:{...remote,mode:'view'}}),cookie=await f.pair();
  const board=(await f.send('/api/board',{headers:{Cookie:cookie}})).json();assert.equal(board.settings.via,'remote');assert.equal(board.canWrite,false);assert.equal(board.canPaneSend,false);assert.equal(board.canOperateMac,false);
  assert.equal((await f.send('/api/board',{via:'local',headers:{Cookie:cookie}})).json().canWrite,false);
  for(const path of ['/api/answer','/api/pane-send','/api/focus','/api/close','/api/x']){const r=await f.post(path,{}, {Cookie:cookie,'X-CoS-Board-Token':token});assert.equal(r.status,403);assert.equal(r.json().code,'remote_forbidden');}
  assert.equal((await f.post('/api/pair-code',{}, {Cookie:cookie})).status,404);assert.equal((await f.send('/api/board',{headers:{'X-CoS-Board-Token':token}})).status,401);
});
test('remote POST のガード順と本文上限、GET に Origin は不要',async t=>{
  const f=await fixture(t,{remote:{...remote,mode:'view'}}),cookie=await f.pair();
  for(const [extra,status,error] of [[{Origin:''},403,'Origin'],[{Origin:'http://127.0.0.1:4270'},403,'Origin'],[{'Sec-Fetch-Site':'cross-site'},403,'Sec-Fetch-Site'],[{'Content-Type':'text/plain'},400,'application/json'],[{},403,'Mac']]){const r=await f.post('/api/answer','{',{Cookie:cookie,...extra});assert.equal(r.status,status);assert.match(r.json().error,new RegExp(error));}
  assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).status,200);
  for(const extra of [{Origin:''},{Origin:'https://other.example.ts.net'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await f.post('/api/pair',{code:'bad'},extra)).status,403);
  assert.equal((await f.post('/api/pair',' '.repeat(257))).status,400);
});
test('answers off でも管理入口は使え、remote answer は404',async t=>{
  const f=await fixture(t,{answers:{enabled:false,token}}),cookie=await f.pair();assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).json().settings.answers,'off');assert.equal((await f.post('/api/answer',{}, {Cookie:cookie,Origin:''})).status,404);
});
test('圧縮は remote の gzip だけで、権限はキャッシュを汚さない',async t=>{
  const f=await fixture(t),cookie=await f.pair();const plain=await f.send('/api/board',{headers:{Cookie:cookie}}),compressed=await f.send('/api/board',{headers:{Cookie:cookie,'Accept-Encoding':'gzip'}});
  assert.equal(compressed.headers['content-encoding'],'gzip');assert.equal(compressed.headers.vary,'Accept-Encoding');assert.deepEqual(JSON.parse(gunzipSync(compressed.bytes)),plain.json());
  const local=await f.send('/api/board',{via:'local',headers:{'Accept-Encoding':'gzip'}});assert.equal(local.headers['content-encoding'],undefined);assert.equal(local.json().canWrite,false);assert.equal(plain.json().canWrite,true);assert.equal(f.reads(),1);assert.equal(f.board.settings,undefined);
});
test('回答と Slack 既読を remote answer から保存し、actor とログを維持する',async t=>{
  const a=await setupAnswer(t);await openAsk(a.args);const open=JSON.parse(await readFile(join(a.dir,'1.open.json')));let seen=false;
  const f=await fixture(t,{readBoard:async()=>({drafts:[],columns:[{cards:[{kind:'task',id:'DEMO-101',asks:[{number:1,openId:open.openId,canAnswer:true}]}]}],slack:{ok:true,items:[{id:'slack:1700000000.000001'}]}}),answers:{enabled:true,token,submit:args=>putAnswer({...args,cosRoot:a.root}),slackSeen:{set:async()=>{seen=true;}}}});
  const cookie=await f.pair();const r=await f.post('/api/answer',{taskId:'DEMO-101',ask:1,openId:open.openId,choice:1,note:''},{Cookie:cookie});assert.equal(r.status,201);const answer=JSON.parse(await readFile(join(a.dir,'1.answer.json')));assert.equal(answer.by,'board');assert.equal(answer.session,null);assert.match(f.logs.at(-1),/ board via=remote$/);
  const mark=await f.post('/api/slack-seen',{id:'slack:1700000000.000001',seen:true},{Cookie:cookie});assert.equal(mark.status,204);assert.equal(seen,true);
});
test('createApp の再起動と30日の失効、origin・cosRoot への束縛',async t=>{
  const f=await fixture(t),cookie=await f.pair();await f.restart();assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).status,200);
  f.clock(Date.parse('2026-12-31T00:00:00Z'));assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).status,401);
  f.clock(Date.parse('2026-12-01T00:00:00Z'));await f.restart({cosRoot:join(f.directory,'other')});assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).status,401);
  await f.restart({remote:{...remote,origin:'https://other.example.ts.net'}});assert.equal((await f.send('/api/board',{headers:{Host:'other.example.ts.net',Cookie:cookie}})).status,401);
});
for(const variant of ['permissions','symlink','version'])test(`再起動で不正な保存を使わない ${variant}`,async t=>{
  const f=await fixture(t),cookie=await f.pair(),path=join(f.directory,`remote-browser-${f.port}.json`);
  if(variant==='permissions')await chmod(path,0o644);
  if(variant==='symlink'){const body=await readFile(path);await unlink(path);await writeFile(path+'.target',body,{mode:0o600});await symlink(path+'.target',path);}
  if(variant==='version'){const body=JSON.parse(await readFile(path));body.version=2;await writeFile(path,JSON.stringify(body));}
  await f.restart();assert.equal((await f.send('/api/board',{headers:{Cookie:cookie}})).status,401);
});
test('2つ目の登録は最初のcookieを失効させ、保存失敗ではコードを復活させない',async t=>{
  const f=await fixture(t),first=await f.pair(),second=await f.pair();assert.equal((await f.send('/api/board',{headers:{Cookie:first}})).status,401);assert.equal((await f.send('/api/board',{headers:{Cookie:second}})).status,200);
  const code=(await f.admin('/api/pair-code')).json().code,path=join(f.directory,`remote-browser-${f.port}.json`);await unlink(path);await mkdir(path);
  const failed=await f.post('/api/pair',{code});assert.equal(failed.status,500);assert.equal(failed.headers['set-cookie'],undefined);assert.equal((await f.post('/api/pair',{code})).status,403);
  const revoke=await f.admin('/api/pair-revoke');assert.equal(revoke.status,500);assert.equal((await f.send('/api/board',{headers:{Cookie:second}})).status,401);
});
test('管理入口はanswersに依らず Origin・Fetch・Content-Type・admin の順で検査',async t=>{
  const f=await fixture(t,{answers:{enabled:false,token}});
  for(const [headers,status,error] of [[{},403,'Origin'],[{Origin:f.localOrigin},400,'application/json'],[{Origin:f.localOrigin,'Content-Type':'application/json','Sec-Fetch-Site':'cross-site'},403,'Sec-Fetch-Site'],[{Origin:f.localOrigin,'Content-Type':'application/json'},403,'トークン']]){
    const r=await f.send('/api/pair-code',{via:'local',method:'POST',headers,body:'{}'});assert.equal(r.status,status);assert.match(r.json().error,new RegExp(error));
  }
});
test('Nodeが拒否する不正なHTTP要求にもReferrer-Policyを付ける',async t=>{
  const f=await fixture(t);const result=await new Promise((resolve,reject)=>{const req=request({host:'127.0.0.1',port:f.port,setHost:false,agent:false},res=>{res.resume();resolve({status:res.statusCode,policy:res.headers['referrer-policy']});});req.on('error',reject);req.end();});assert.deepEqual(result,{status:400,policy:'no-referrer'});
});
test('HTTPパーサーの400にもReferrer-Policyを付ける',async t=>{
  const f=await fixture(t);const response=await new Promise((resolve,reject)=>{const socket=connect(f.port,'127.0.0.1',()=>socket.write('@ / HTTP/1.1\r\nHost: localhost\r\n\r\n'));let text='';socket.on('data',chunk=>{text+=chunk;});socket.on('end',()=>resolve(text));socket.on('error',reject);});assert.match(response,/HTTP\/1.1 400 Bad Request/);assert.match(response,/Referrer-Policy: no-referrer/i);
});

test('静的・API・拒否・未検出の全応答を同一originに制限する',async t=>{
  const f=await fixture(t);
  for(const [path,options] of [['/',{}],['/missing',{via:'local'}],['/api/board',{via:'local'}],['/api/board',{}],['/api/board',{headers:{Host:'invalid'}}]]){
    const r=await f.send(path,options);assert.equal(r.headers['cross-origin-resource-policy'],'same-origin');
  }
  const cookie=await f.pair();
  const compressed=await f.send('/api/board',{headers:{Cookie:cookie,'Accept-Encoding':'gzip'}});
  assert.equal(compressed.headers['cross-origin-resource-policy'],'same-origin');
  assert.equal((await f.admin('/api/pair-revoke')).headers['cross-origin-resource-policy'],'same-origin');
});

for(const mode of ['answer','operate'])test(`one-tap remote ${mode} の capability と Mac 操作`,async t=>{const f=await fixture(t,{remote:{...remote,mode}}),cookie=await f.pair(),b=(await f.send('/api/board',{headers:{Cookie:cookie}})).json();for(const key of ['canPaneSend','canPermissionSend','canRunWork'])assert.equal(b[key],mode==='operate');for(const path of ['/api/focus','/api/close'])assert.equal((await f.post(path,{}, {Cookie:cookie})).status,403);});
