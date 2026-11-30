import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {join} from 'node:path';
import {setup,question} from './answer-helpers.js';
import {parseAskContract} from '../src/answer/ask-contract.js';
import {parseAsk} from '../src/parse/ask.js';
import {waitForAnswers} from '../src/answer/wait.js';
import {openAsk} from '../src/answer/operations.js';
const info={start:'開始',parent:1,command:'claude'};
const ioError=()=>Object.assign(new Error('一時的な読み取り失敗'),{code:'EIO'});
function guard(t){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),20000);t.after(()=>{clearTimeout(timer);controller.abort();});return controller.signal;}
function mockFs(t,name,implementation){const original=fs[name];t.mock.method(fs,name,(...args)=>implementation(original,...args));syncBuiltinESMExports();t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});}

test('依頼番号の説明付き表記を受け入れ、表示用の番号と一致する',()=>{
 for(const value of ['1（全 2 問のうち 1 問目）','12 補足','12: 補足','123説明','1']){
  const source=question.replace('依頼: 2','依頼: '+value),parsed=parseAskContract(source);
  assert.equal(parsed.ok,true,value);assert.equal(parsed.value.request,parseAsk(source).request,value);
 }
 for(const value of ['1a','12Z 説明','1.2','12. 補足','1e3','番号1','9007199254740992 説明'])assert.equal(parseAskContract(question.replace('依頼: 2','依頼: '+value)).ok,false,value);
});
test('ps の一時失敗は再点検し、成功したら連続失敗数をリセットする',async t=>{
 const {args}=await setup(t);let checks=0,loops=0;
 const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1,signal:guard(t)},{alive:()=>++loops<70,processInfo:async()=>{checks++;if([2,3,4,5,7,8,9,10].includes(checks))throw ioError();return info;}});
 assert.equal(result.code,6);assert.match(result.reason,/プロセスが終了/);assert.ok(checks>=11);
});
test('ps が連続5回失敗したら終了し、起動時の失敗は即座に終了する',async t=>{
 const {args}=await setup(t);let checks=0;
 const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1,signal:guard(t)},{alive:()=>true,processInfo:async()=>{if(++checks>1)throw ioError();return info;}});
 assert.equal(result.code,6);assert.equal(checks,6);assert.match(result.reason,/5/);
 checks=0;const startup=await waitForAnswers({...args,ownerPid:123},{alive:()=>true,processInfo:async()=>{checks++;throw ioError();}});assert.equal(startup.code,6);assert.equal(checks,1);
});
for(const kind of ['directory','records','heartbeat','lead']) for(const permanent of [false,true])test(`${kind} の読み取り失敗は${permanent?'連続5回で終了':'回復すれば待ち受けを続ける'}`,async t=>{
 const {root,dir,args}=await setup(t);await openAsk(args);let armed=false,failures=0,loops=0;
 const target=kind==='directory'?join(root,'tasks',args.id):kind==='records'?join(dir,'1.open.json'):kind==='heartbeat'?join(dir,'wait.json'):join(dir,'../lead');
 const method=kind==='directory'?'lstat':'open';
 mockFs(t,method,async(original,path,...rest)=>{
  if(armed&&String(path)===target&&(permanent||failures<2)){failures++;throw ioError();}
  return original(path,...rest);
 });
 const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1,signal:guard(t)},{alive:()=>{armed=true;return ++loops<20;},processInfo:async()=>info});
 assert.equal(result.code,6);
 if(permanent){assert.match(result.reason,/5/);assert.ok(failures>=5);}
 else {assert.equal(failures,2);assert.match(result.reason,/プロセスが終了/);}
});
test('待ち受け中にleadが交代したら、回答を通知せず終了する',async t=>{
 const {dir,args}=await setup(t);let checks=0;
 const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1,signal:guard(t)},{alive:()=>true,processInfo:async()=>{if(++checks===2)await fs.writeFile(join(dir,'../lead'),'new-session\n');return info;}});
 assert.equal(result.code,6);assert.match(result.reason,/主担当/);assert.equal(result.stdout,'');assert.ok(!(await fs.readdir(dir)).includes('wait.json'));
});
test('heartbeat は起動時に読んだleadのsessionを保持する',async t=>{
 const {dir,args}=await setup(t);let observed=null,loops=0;
 mockFs(t,'rename',async(original,from,to)=>{if(to===join(dir,'wait.json'))observed=JSON.parse(await fs.readFile(from,'utf8'));return original(from,to);});
 const result=await waitForAnswers({...args,ownerPid:123,intervalMs:1,signal:guard(t)},{alive:()=>{if(++loops===1)args.actor.session='changed-object';return loops<4;},processInfo:async()=>info});
 // 初回の書き込み内容を検査し、終了時は元どおり削除する。
 assert.equal(result.code,6);assert.match(result.reason,/プロセスが終了/);assert.equal(observed.session,'lead-session');
});
