import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile,stat,symlink,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSlackNames,readSlackNamesConfig} from '../src/io/slack-names.js';

const day=86400000;
const config={keychainService:'example-service',names:{S1:'team-a',U2:'例'}};
const user={ok:true,user:{real_name:' 例 太郎 ',name:'例'}};
const failure=error=>({ok:false,error});
async function setup(t){
  const directory=await mkdtemp(join(tmpdir(),'slack-names-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const logs=[],calls=[],keys=[],responses=[];
  const clock={at:0};
  const options={directory,config,now:()=>clock.at,log:l=>logs.push(l),
    key:async service=>{keys.push(service);return 'fake-token';},
    fetch:async(url,init)=>{
      calls.push([String(url),init]);
      const result=responses.shift()??user;
      if(result instanceof Error)throw result;
      return result instanceof Response?result:Response.json(result);
    }};
  return {options,clock,keys,calls,logs,responses,path:join(directory,'slack-names.json')};
}
async function run(store,ids=['U1']){
  assert.equal(store.request(ids),undefined);
  await store.idle();
}

test('設定がなければ無効、不正な項目だけを値を出さずに除く',async t=>{
  const {options,path,keys}=await setup(t);
  const read=()=>readSlackNamesConfig({env:{COS_BOARD_CONFIG:path}});
  const empty={keychainService:null,names:{},reason:null};
  assert.deepEqual(await read(),empty);
  await writeFile(path,'{}');
  assert.deepEqual(await read(),empty);
  const store=await createSlackNames({...options,config:empty});
  assert.equal(store.enabled,false);
  await run(store);
  assert.deepEqual(keys,[]);
  await writeFile(path,JSON.stringify({slackNames:{...config,names:{...config.names,X1:'秘密',U1:'a\tb',G1:'a\u202eb',C1:'a'.repeat(81),U3:'  '}}}));
  assert.deepEqual(await read(),{...config,reason:'Slack の名前の設定: 不正な項目を除外しました'});
});

test('控えを再利用し、見つからない ID は24時間、名前は7日で更新する',async t=>{
  const {options,clock,keys,calls,responses,path}=await setup(t);
  const ids=['S1','S2','U2','C1','W1','G1'];
  responses.push(failure('channel_not_found'),user,{ok:true,channel:{name:'general'}});
  const store=await createSlackNames(options);
  assert.equal(store.enabled,true);
  await run(store,ids);
  assert.deepEqual(store.lookup(ids),{...config.names,W1:'例 太郎',G1:'general'});
  assert.deepEqual(calls.map(([url])=>url),['https://slack.com/api/conversations.info?channel=C1',
    'https://slack.com/api/users.info?user=W1','https://slack.com/api/conversations.info?channel=G1']);
  const init=calls[1][1];
  assert.deepEqual([init.method,init.redirect,init.headers.Authorization],['GET','error','Bearer fake-token']);
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal((await stat(path)).mode&0o777,0o600);
  assert.doesNotMatch(await readFile(path,'utf8'),/fake-token/);
  const again=await createSlackNames(options);
  assert.deepEqual(again.lookup(ids),store.lookup(ids));
  clock.at=day-1;await run(again,ids);
  assert.equal(calls.length,3);
  responses.push({ok:true,channel:{name:'general'}});
  clock.at=day;await run(again,ids);
  assert.equal(calls.length,4);
  clock.at=7*day-1;await run(again,ids);
  assert.equal(calls.length,4);
  responses.push(failure('user_not_found'),failure('channel_not_found'));
  clock.at=7*day;await run(again,ids);
  assert.equal(calls.length,6);
  assert.equal(again.lookup(ids).W1,'例 太郎');
  assert.deepEqual(keys,Array(3).fill('example-service'));
  const manual=await createSlackNames({...options,config:{names:{W1:'例'}}});
  await run(manual,['U3']);
  assert.deepEqual(manual.lookup(['W1']),{W1:'例'});
  assert.equal(keys.length,3);
});

test('不正な取得名を除き、空欄はプロフィール、ユーザー名の順で補う',async t=>{
  const {options,responses}=await setup(t);
  const store=await createSlackNames(options);
  responses.push(...['a\tb','a\u202eb','a'.repeat(81)].map(real_name=>({ok:true,user:{real_name}})),
    {ok:true,user:{real_name:' ',profile:{real_name:'例',display_name:'別'}}},
    {ok:true,user:{profile:{display_name:'表示'}}},{ok:true,user:{name:'代替'}});
  const ids=['U3','U4','U5','U6','U7','U8'];
  await run(store,ids);
  assert.deepEqual(store.lookup(ids),{U6:'例',U7:'表示',U8:'代替'});
});

test('使えない名前の欄は飛ばし、次の欄の名前を使う',async t=>{
  const {options,responses}=await setup(t);
  const store=await createSlackNames(options);
  responses.push({ok:true,user:{real_name:'a'.repeat(81),profile:{real_name:'a\u202eb',display_name:' 表示 '},name:'代替'}});
  await run(store);
  assert.deepEqual(store.lookup(['U1']),{U1:'表示'});
});

test('認証・通信の失敗で後続を止め、間隔を延ばし、旧名とログの機密を守る',async t=>{
  const {options,clock,calls,logs,responses}=await setup(t);
  const store=await createSlackNames(options);
  await run(store);
  clock.at=7*day;
  responses.push(failure('invalid_auth'),new Error('fake-token 例 太郎'),new Response('invalid'),
    new Response('例 太郎',{status:500}),failure('invalid_auth'));
  for(const seconds of [30,60,120,300,300]){
    const before=calls.length;
    await run(store,['U1','U3']);
    assert.equal(store.lookup(['U1']).U1,'例 太郎');
    clock.at+=seconds*1000-1;await run(store);
    assert.equal(calls.length,before+1);
    clock.at++;
  }
  await run(store);
  assert.equal(calls.length,7);
  assert.ok(logs.length);
  assert.equal(new Set(logs).size,logs.length);
  assert.doesNotMatch(logs.join(''),/fake-token|例 太郎/);
});

test('鍵の失敗、429、ratelimited の待機を守る',async t=>{
  const {options,clock,calls,responses}=await setup(t);
  let attempts=0;
  options.key=async()=>{if(++attempts===1)throw Error();return 'fake-token';};
  responses.push(new Response(null,{status:429,headers:{'Retry-After':'13'}}),failure('ratelimited'));
  const store=await createSlackNames(options);
  for(const seconds of [30,13,60]){
    const before=attempts;
    await run(store,['U1','U3']);
    clock.at+=seconds*1000-1;await run(store);
    assert.equal(attempts,before+1);
    assert.equal(calls.length,before);
    clock.at++;
  }
  await run(store);
  assert.equal(calls.length,3);
});

test('1回20件、実行中と開始後5秒間は重ねない',async t=>{
  const {options,clock,calls}=await setup(t);
  const store=await createSlackNames(options);
  const ids=Array.from({length:21},(_,i)=>'U'+(10+i));
  store.request(ids);
  store.request(['U1']);
  await store.idle();
  assert.equal(calls.length,20);
  clock.at=4999;await run(store,ids);
  assert.equal(calls.length,20);
  clock.at++;await run(store,ids);
  assert.equal(calls.length,21);
});

test('壊れた控え、リンク、保存失敗でもメモリで続ける',async t=>{
  const {options,path,clock,logs}=await setup(t);
  await writeFile(path,'{');
  const empty=await createSlackNames(options);
  assert.deepEqual(empty.lookup(['U1']),{});
  assert.equal(logs.length,1);
  await rm(path);
  const target=join(options.directory,'target');
  await writeFile(target,JSON.stringify({version:1,entries:{U1:{name:'秘密',at:0}}}));
  await symlink(target,path);
  const store=await createSlackNames(options);
  assert.deepEqual(store.lookup(['U1']),{});
  await rm(path);await mkdir(path);
  await run(store);
  clock.at=5000;await run(store,['U3']);
  assert.deepEqual(store.lookup(['U1','U3']),{U1:'例 太郎',U3:'例 太郎'});
  assert.equal(logs.length,3);
  assert.doesNotMatch(logs.join(''),/秘密|例 太郎|fake-token/);
});

test('2,000 件を超えると古い順に捨て、所有者の違う控えや 1 MB 超の控えを使わない',async t=>{
  const {options,path,clock,logs}=await setup(t);
  const entries=Object.fromEntries(Array.from({length:2001},(_,i)=>['W'+i,{name:'例',at:i}]));
  await writeFile(path,JSON.stringify({version:1,entries}));
  const store=await createSlackNames(options);
  assert.deepEqual(store.lookup(['W0','W1']),{W1:'例'});
  clock.at=3000;
  await run(store);
  assert.deepEqual(store.lookup(['W1','W2']),{W2:'例'});
  assert.equal(Object.keys(JSON.parse(await readFile(path,'utf8')).entries).length,2000);
  const unsafe=await createSlackNames({...options,uid:process.getuid()+1});
  assert.deepEqual(unsafe.lookup(['W2']),{});
  await writeFile(path,JSON.stringify({version:1,entries})+' '.repeat(1048576));
  const large=await createSlackNames(options);
  assert.deepEqual(large.lookup(['W2']),{});
  assert.equal(logs.length,2);
});

test('途中の認証失敗でも先に得た名前は保存し、成功した回で待ち時間を戻す',async t=>{
  const {options,clock,responses,calls}=await setup(t);
  responses.push(user,failure('token_expired'),user,failure('not_authed'));
  const store=await createSlackNames(options);
  await run(store,['U1','U3','U4']);
  assert.deepEqual((await createSlackNames(options)).lookup(['U1','U3']),{U1:'例 太郎'});
  clock.at=30000;await run(store,['U3']);
  clock.at+=5000;await run(store,['U4']);
  clock.at+=30000;await run(store,['U4']);
  assert.equal(calls.length,5);
  assert.deepEqual(store.lookup(['U4']),{U4:'例 太郎'});
});

test('resolve は取得を始め、次回は名前を返す',async t=>{
  const {options}=await setup(t);
  const {resolve,idle}=await createSlackNames(options);
  assert.deepEqual(resolve(['U1']),{});
  await idle();
  assert.deepEqual(resolve(['U1']),{U1:'例 太郎'});
});

test('無効な resolve は null を返す',async t=>{
  const {options}=await setup(t);
  const {resolve}=await createSlackNames({...options,config:{}});
  assert.equal(resolve(['U1']),null);
});

test('ID 固有の失敗だけを名前なしとして控える',async t=>{
  const {options,responses,path,logs}=await setup(t);
  const errors=['user_not_found','users_not_found','user_not_visible','channel_not_found'];
  responses.push(...errors.map(failure));
  const ids=['U1','U3','W1','C1'];
  await run(await createSlackNames(options),ids);
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')).entries,
    Object.fromEntries(ids.map(id=>[id,{name:null,at:0}])));
  for(const code of errors)assert.ok(logs.some(line=>line.includes(code)),code);
});

test('権限不足と知らない失敗は控えを変えず次へ進み、その ID だけを1時間見送る',async t=>{
  const {options,clock,calls,responses,path,logs}=await setup(t);
  const store=await createSlackNames(options);
  await run(store);
  clock.at=7*day;
  const ids=['U1','U3','W1','C1'];
  const errors=['missing_scope','no_permission','access_denied','unknown_example'];
  responses.push(...errors.map(failure),user);
  await run(store,[...ids,'U4']);
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')).entries,
    {U1:{name:'例 太郎',at:0},U4:{name:'例 太郎',at:7*day}});
  for(const code of errors)assert.ok(logs.some(line=>line.includes(code)),code);
  clock.at+=5000;await run(store,[...ids,'U5']);
  assert.equal(calls.length,7);
  assert.match(calls.at(-1)[0],/user=U5$/);
  clock.at=7*day+3600000-1;await run(store,ids);
  assert.equal(calls.length,7);
  clock.at++;await run(store,ids);
  assert.equal(calls.length,11);
});

test('権限不足でも再起動後はすぐ取り直す',async t=>{
  const {options,responses,path}=await setup(t);
  responses.push(failure('missing_scope'));
  await run(await createSlackNames(options));
  await assert.rejects(readFile(path),{code:'ENOENT'});
  const again=await createSlackNames(options);
  await run(again);
  assert.deepEqual(again.lookup(['U1']),{U1:'例 太郎'});
});

test('一時的な失敗は後続を止め、控えを変えず30秒から5分まで待つ',async t=>{
  const {options,responses,clock,calls,path,logs}=await setup(t);
  const store=await createSlackNames(options);
  await run(store);
  clock.at=7*day;
  for(const [code,seconds] of [['internal_error',30],['fatal_error',60],['service_unavailable',120],
    ['request_timeout',300]]){
    responses.push(failure(code));
    const before=calls.length;
    await run(store,['U1','U3']);
    assert.equal(calls.length,before+1);
    assert.deepEqual(JSON.parse(await readFile(path,'utf8')).entries.U1,{name:'例 太郎',at:0});
    assert.ok(logs.some(line=>line.includes(code)),code);
    clock.at+=seconds*1000-1;await run(store,['U3']);
    assert.equal(calls.length,before+1);
    clock.at++;
  }
  await run(store);
  assert.equal(calls.length,6);
});

test('ログには安全な形式のエラーコードだけを添える',async t=>{
  const {options,responses,logs,clock}=await setup(t);
  const store=await createSlackNames(options);
  for(const error of ['invalid_auth','ratelimited','a'.repeat(40),'a'.repeat(41),'fake-token 例 太郎',['secret']]){
    responses.push({...failure(error),body:'架空の本文'});
    await run(store);
    clock.at+=3600000;
  }
  const text=logs.join('\n');
  assert.match(text,/invalid_auth/);
  assert.match(text,/ratelimited/);
  assert.match(text,/a{40}/);
  assert.doesNotMatch(text,/a{41}|fake-token|例 太郎|secret|架空の本文/);
});
