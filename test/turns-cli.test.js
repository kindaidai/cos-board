import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fakeHerdr,readCalls} from './helpers.js';
import {question} from './answer-helpers.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {readSources} from '../src/io/read-sources.js';
import {createHerdr} from '../src/io/herdr-cli.js';
import {buildBoard} from '../src/judge/build-board.js';
import {createApp} from '../src/server/app.js';
import {runTurns} from '../src/turns/run.js';

const clean=value=>String(value??'-').replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ');
const tsv=turns=>turns.map(r=>[r.kind,r.label,r.taskId,r.deadline,r.summary].map(clean).join('\t')+'\n').join('');
async function setup(t){
 const directory=await mkdtemp(join(tmpdir(),'turns-cli-'));t.after(()=>rm(directory,{recursive:true,force:true}));const root=join(directory,'cos');await mkdir(root);
 const rows=[['DEMO-101','wD1','主担当: 作業中'],['DEMO-102','wD2','ユーザー: PR をマージ'],['DEMO-103','wD3','あなた: 場所を閉じる']];
 await writeFile(join(root,'ledger.md'),'# 台帳\n\n## 進行中\n| ID | 状態 | 題 | workspace | 次の一手（誰が・何を） | 更新 |\n| --- | --- | --- | --- | --- | --- |\n'+rows.map(([id,w,action])=>`| ${id} | 作業中 | 調査 | ${w} | ${action} | 12-01 09:00 |`).join('\n')+'\n');
 for(const [id,w] of rows){const dir=join(root,'tasks',id);await mkdir(join(dir,'ask'),{recursive:true});await writeFile(join(dir,'lead'),'lead-session\n');await writeFile(join(dir,'state.md'),`- 段階: 稼働\n- workspace: ${w}\n- 主担当: 名前 ${id} / pane ${w}:p1 / agent claude / セッションは lead\n## 依頼\n| 番号 | 送達 |\n| --- | --- |\n| 2 | 受領済み |\n`);}
 const dir=join(root,'tasks/DEMO-101/ask');await writeFile(join(dir,'1.md'),question);await writeFile(join(dir,'2.md'),question.replace('ask/1','ask/2'));
 const args={cosRoot:root,id:'DEMO-101',ask:2,actor:{role:'lead',session:'lead-session'},now:new Date('2026-12-01T00:00:00Z')};assert.equal((await openAsk({...args,ask:1})).code,'ok');assert.equal((await openAsk(args)).code,'ok');assert.equal((await putAnswer({...args,choice:1})).code,'ok');
 const workspaces=[...rows.map(([,id],i)=>({workspace_id:id,number:i+1,label:'調査'})),{workspace_id:'wSolo',number:4,label:'単独'}];
 const agents=[...rows.map(([id,w])=>({workspace_id:w,pane_id:w+':p1',name:id,agent:'claude',agent_status:id==='DEMO-101'?'blocked':'working',agent_session:'lead-session',cwd:'/demo'})),{workspace_id:'wSolo',pane_id:'wSolo:p1',name:'solo',agent:'claude',agent_status:'blocked',cwd:'/demo'}];
 const env={...process.env,FAKE_HERDR_WORKSPACES:JSON.stringify({result:{workspaces}}),FAKE_HERDR_AGENTS:JSON.stringify({result:{agents}}),FAKE_HERDR_CALLS:join(directory,'calls')};
 return {directory,root,env,agents};
}
function run(f,args=[],command=process.execPath){return new Promise((resolve,reject)=>{const child=spawn(command,command===process.execPath?['bin/cos-turns.js','--cos-root',f.root,'--herdr',fakeHerdr,...args]:['--cos-root',f.root,'--herdr',fakeHerdr,...args],{env:f.env});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));});}
test('CLI JSON and TSV match /api/board turns, preserve order, read permission screens and omit answered ask',async t=>{
 const f=await setup(t),herdr=createHerdr({path:fakeHerdr,env:f.env});
 const server=createApp({herdr,readBoard:async()=>buildBoard(await readSources({cosRoot:f.root,herdr}),new Date())});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const board=await (await fetch(`http://127.0.0.1:${server.address().port}/api/board`)).json();
 assert.deepEqual(new Set(board.turns.map(r=>r.kind)),new Set(['ask','permission','merge','manual']));assert.ok(board.turns.some(r=>r.taskId===null));assert.ok(board.turns.some(r=>r.deadline));assert.ok(!board.turns.some(r=>r.askFile==='2.md'));
 const json=await run(f,['--json']);assert.equal(json.code,0,json.stderr);assert.deepEqual(JSON.parse(json.stdout),board.turns);assert.equal(json.stderr,'');
 const plain=await run(f);assert.equal(plain.code,0,plain.stderr);assert.equal(plain.stdout,tsv(board.turns));
 const calls=await readCalls(f.env.FAKE_HERDR_CALLS);assert.equal(calls.filter(a=>a[1]==='read').length,6);
});
test('Herdr failure returns available rows with code1 and incomplete warning',async t=>{
 const f=await setup(t);f.env.FAKE_HERDR_FAIL='all';const r=await run(f);assert.equal(r.code,1,r.stderr);assert.match(r.stdout,/merge\t/);assert.match(r.stdout,/manual\t/);assert.doesNotMatch(r.stdout,/permission\t/);assert.match(r.stderr,/Herdr.*(欠け|不完全)/);
});
test('partial Herdr listing also signals incomplete output',async t=>{
 const f=await setup(t);f.env.FAKE_HERDR_AGENTS=JSON.stringify({result:{agents:[...f.agents,{agent:'claude'}]}});const r=await run(f,['--json']);assert.equal(r.code,1);assert.ok(JSON.parse(r.stdout).length);assert.match(r.stderr,/Herdr/);
});
test('missing, unreadable or malformed ledger and invalid args give code2, empty stdout',async t=>{
 const f=await setup(t);for(const args of [['--bad'],['--herdr'],['--json','value']]){const r=await run(f,args);assert.equal(r.code,2);assert.equal(r.stdout,'');}
 await writeFile(join(f.root,'ledger.md'),'破損');let r=await run(f);assert.equal(r.code,2);assert.equal(r.stdout,'');
 await rm(join(f.root,'ledger.md'));r=await run(f,['--json']);assert.equal(r.code,2);assert.equal(r.stdout,'');
 await symlink(join(f.root,'tasks/DEMO-101/lead'),join(f.root,'ledger.md'));r=await run(f);assert.equal(r.code,2);assert.equal(r.stdout,'');
});
test('empty turns emit nothing, JSON emits empty array; wrapper resolves symlink',async t=>{
 const f=await setup(t);await writeFile(join(f.root,'ledger.md'),'## 進行中\n| ID | 状態 |\n| --- | --- |\n');f.env.FAKE_HERDR_WORKSPACES='{"result":{"workspaces":[]}}';f.env.FAKE_HERDR_AGENTS='{"result":{"agents":[]}}';
 const link=join(f.directory,'cos-turns');await symlink(resolve('bin/cos-turns'),link);const r=await run(f,[],link);assert.equal(r.code,0,r.stderr);assert.equal(r.stdout,'');const json=await run(f,['--json']);assert.equal(json.code,0,json.stderr);assert.deepEqual(JSON.parse(json.stdout),[]);
});
test('TSV sanitizes controls without changing JSON turns and runtime failure is code2',async()=>{
 const turns=[{kind:'manual',label:null,taskId:null,deadline:null,summary:'一\n二\t三\x00四\u0085五'}],board={ledger:{ok:true},herdr:{ok:true},turns};
 const deps={read:async()=>({}),build:()=>board};assert.equal((await runTurns({},deps)).stdout,'manual\t-\t-\t-\t一 二 三 四 五\n');assert.deepEqual(JSON.parse((await runTurns({json:true},deps)).stdout),turns);
 const r=await runTurns({},{read:async()=>{throw Error('読み取り失敗');}});assert.equal(r.code,2);assert.equal(r.stdout,'');assert.match(r.stderr,/読み取り失敗/);
});

test('fix1-5: partial ledger emits readable turns with code1 and bad line number',async t=>{
 const f=await setup(t),ledger=join(f.root,'ledger.md');const before=await run(f,['--json']);assert.equal(before.code,0);
 await writeFile(ledger,(await readFile(ledger,'utf8'))+'| 壊れた行 |\n');
 const json=await run(f,['--json']);assert.equal(json.code,1);assert.deepEqual(JSON.parse(json.stdout),JSON.parse(before.stdout));assert.match(json.stderr,/台帳.*9 行/);
 const plain=await run(f);assert.equal(plain.code,1);assert.match(plain.stdout,/merge\t/);assert.match(plain.stderr,/9 行/);
 f.env.FAKE_HERDR_FAIL='all';const both=await run(f);assert.equal(both.code,1);assert.match(both.stderr,/9 行/);assert.match(both.stderr,/Herdr/);
});
