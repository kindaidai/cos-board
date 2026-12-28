import test from 'node:test';
import assert from 'node:assert/strict';
import {httpFixture,all,token} from './one-tap-helpers.js';
import {showBoard} from './asks-dom-helper.js';
import {writeFile,readFile,rename,stat,utimes} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setup,question} from './answer-helpers.js';
import * as ops from '../src/answer/operations.js';
import {readAskRecords,createRecordCache} from '../src/answer/store.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {validateBoard} from '../src/contract.js';
import {answerability} from '../src/answer/answerability.js';
import {taskAsks} from '../src/judge/task-asks.js';
import {deadlineView} from '../public/turn-view.js';
const now=new Date('2026-11-30T00:00:00Z');
const text=text=>({kind:'text',text});
const ledger='## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-101 | 作業中 | デモ | wD1 |\n';
const stateText='- 段階: 稼働\n- workspace: wD1\n- 主担当: 名前 DEMO-101 / pane wD1:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 2 | 作業 | 受領済み |\n';
const herdr={ok:true,workspaces:[{workspace_id:'wD1',number:1,label:'デモ'}],agents:[{name:'DEMO-101',workspace_id:'wD1',pane_id:'wD1:p1',agent:'claude',agent_session:'lead-session',agent_status:'working'}]};
const fakeHerdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:{[kind==='agent'?'agents':'workspaces']:kind==='agent'?herdr.agents:herdr.workspaces}})})};
async function boardFixture(t){const fixture=await setup(t);await writeFile(join(fixture.root,'ledger.md'),ledger);await writeFile(join(fixture.dir,'../state.md'),stateText);await writeFile(join(fixture.dir,'../report.log'),'1\t2026-11-30T00:00:00Z\t2\tneed-user\twD1:p1\task/1 を選ぶ');await writeFile(join(fixture.dir,'../brief.md'),'');return fixture;}
const cardOf=b=>b.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-101');
const getBoard=async(root,extra={})=>buildBoard(await readSources({cosRoot:root,herdr:fakeHerdr,...extra}),now);
test('API の7状態、待受・主担当、配達バッジ、規則11から9への復帰を契約どおり出す',async t=>{
 const {root,dir,args}=await boardFixture(t);await ops.openAsk(args);
 let board=await getBoard(root),card=cardOf(board);assert.deepEqual(validateBoard(board),[]);assert.equal(card.asks[0].protocol,2);assert.equal(card.rule,'11');assert.equal(card.asks[0].state,'waiting');assert.equal(card.asks[0].answerBlocked,null);assert.equal(card.leadWorking,true);assert.deepEqual(card.waiter,{alive:false});
 await writeFile(join(dir,'wait.json'),JSON.stringify({version:1,task:args.id,session:'lead-session',owner:randomUUID(),pid:123,startedAt:now.toISOString(),at:now.toISOString()}));
 board=await getBoard(root);assert.equal(cardOf(board).waiter.alive,true);
 await ops.putAnswer({...args,choice:1});board=await getBoard(root);card=cardOf(board);assert.equal(card.rule,'9');assert.equal(card.asks[0].state,'answered');assert.ok(card.badges.includes('答えを配達中'));assert.equal(card.asks[0].body,null);assert.equal(card.asks[0].answerBlocked,null);
 await writeFile(join(dir,'../brief.md'),'# ask/1 への答え');board=await getBoard(root);assert.equal(cardOf(board).asks[0].state,'answered');
 await ops.ackAnswer(args);board=await getBoard(root);assert.equal(cardOf(board).asks[0].state,'acked');assert.ok(cardOf(board).badges.includes('答えを適用中'));
 await ops.markApplied(args);board=await getBoard(root);assert.equal(cardOf(board).asks[0].state,'applied');
 await writeFile(join(dir,'2.md'),question);await ops.openAsk({...args,ask:2});await ops.withdrawAsk({...args,ask:2,reason:'中止'});assert.equal(cardOf(await getBoard(root)).asks.find(a=>a.number===2).state,'withdrawn');
 await writeFile(join(dir,'3.md'),question);await writeFile(join(dir,'../brief.md'),'# ask/1 への答え\n# ask/3 への答え');assert.equal(cardOf(await getBoard(root)).asks.find(a=>a.number===3).state,'legacy-answered');
 await writeFile(join(dir,'1.ack.json'),'{');board=await getBoard(root);assert.equal(cardOf(board).asks[0].state,'error');assert.deepEqual(validateBoard(board),[]);
});
test('旧経路の印だけは waiting と診断、曖昧な名前はerror、改変は要確認',async t=>{
 const {root,dir,args}=await boardFixture(t);await ops.openAsk(args);await writeFile(join(dir,'../brief.md'),'# ask/1 への答え');
 let card=cardOf(await getBoard(root));assert.equal(card.asks[0].state,'waiting');assert.equal(card.asks[0].answered,false);assert.ok(card.diagnostics.includes('ask/1: 依頼の形で届いた答えがある（主担当の put 待ち）'));
 await ops.putAnswer({...args,choice:1});assert.equal(cardOf(await getBoard(root)).asks[0].state,'answered');
 await writeFile(join(dir,'1.md'),question+'変更');card=cardOf(await getBoard(root));assert.equal(card.asks[0].rewritten,true);assert.match(card.needsCheck,/書き換え/);
 await writeFile(join(dir,'001.md'),'');card=cardOf(await getBoard(root));assert.equal(card.asks[0].state,'error');assert.match(card.needsCheck,/問いの記録を読めない/);
});
test('未解決は200件を超えても全部読み、解決済みのキャッシュはinode・mtime・sizeで無効化する',async t=>{
 const {root,dir,args}=await boardFixture(t);await ops.openAsk(args);const open=(await readAskRecords(root,args.id))[0].open;
 await Promise.all(Array.from({length:210},async(_,i)=>{const n=i+2;await writeFile(join(dir,`${n}.md`),question);await writeFile(join(dir,`${n}.open.json`),JSON.stringify({...open,ask:n,openId:randomUUID()}));}));
 const sources=await readSources({cosRoot:root,herdr:fakeHerdr});assert.equal(sources.tasks[args.id].asks.files.length,211);assert.equal(sources.tasks[args.id].asks.omitted,0);
 await ops.putAnswer({...args,choice:1});await ops.ackAnswer(args);await ops.markApplied(args);
 const cache=createRecordCache();await readAskRecords(root,args.id,{cache});assert.equal(cache.size,1);const previous=[...cache.values()][0];await readAskRecords(root,args.id,{cache});assert.equal([...cache.values()][0],previous);
 const path=join(dir,'1.applied.json'),content=await readFile(path,'utf8');await rename(path,path+'.old');await writeFile(path,content.replace('false','true '));const records=await readAskRecords(root,args.id,{cache});assert.ok(records[0].error);assert.equal(cache.size,0);
});
test('回答可否は列・依頼表の信頼性に依存せず、各ガードを順番に判定する',()=>{
 const args={enabled:true,row:{id:'DEMO-101',workspace:'wD1',ledgerStateRaw:'作業中'},state:{structureTrusted:true,workspace:'wD1',lead:{pane:'wD1:p1'},phase:'稼働',requestsTrusted:false},lead:'lead-session',herdr,ask:{protocol:2,state:'waiting',open:{session:'lead-session'},rewritten:false},heartbeat:{session:'lead-session',at:now.toISOString()},now};
 assert.deepEqual(answerability(args),{ok:true});
 const cases=[['disabled',{enabled:false}],['task_inactive',{row:{...args.row,ledgerStateRaw:'完了'}}],['lead_missing',{herdr:{...herdr,agents:[]}}],['not_open',{ask:{...args.ask,protocol:1}}],['open_stale',{ask:{...args.ask,open:{session:'old'}}}],['record_error',{ask:{...args.ask,state:'error',error:'壊れた'}}],['mixed_protocol',{ask:{...args.ask,mixedProtocol:true}}],['ask_changed',{ask:{...args.ask,rewritten:true}}],['already_answered',{ask:{...args.ask,state:'answered'}}]];
 for(const [code,change] of cases)assert.equal(answerability({...args,...change}).code,code);
 assert.equal(answerability({...args,enabled:false,heartbeat:null,herdr:{ok:false}}).code,'disabled');
 assert.deepEqual(answerability({...args,heartbeat:null}),{ok:true});
});
test('protocol 2 の waiting はstaleにせず、期限順・答えの経過60秒を反映する',async t=>{
 const {root,dir,args}=await boardFixture(t);await ops.openAsk(args);await writeFile(join(dir,'../state.md'),stateText.replace('| 2 | 作業','| 3 | 作業'));await writeFile(join(dir,'../report.log'),'1\t2026-11-30T00:00:00Z\t3\tworking\twD1:p1\t作業');
 assert.equal(cardOf(await getBoard(root)).asks[0].stale,false);
 await ops.putAnswer({...args,choice:1,now:new Date(+now-60000)});let card=cardOf(await getBoard(root));assert.equal(card.asks[0].stale,false);assert.match(card.needsCheck,/届いていない/);
 await writeFile(join(dir,'2.md'),question.replace('12-01','11-30'));await ops.openAsk({...args,ask:2});await writeFile(join(dir,'3.md'),question);await ops.openAsk({...args,ask:3});
 const board=await getBoard(root);const turns=board.turns.filter(t=>t.askFile);assert.deepEqual(turns.map(t=>t.askFile),['2.md','3.md']);assert.equal(turns[0].canAnswer,false);assert.ok(turns[0].openId);assert.ok(turns[0].deadline);assert.equal(turns[0].answerBlocked,null);
});
test('期限は残り時間と期限切れを示す',()=>{
 assert.deepEqual(deadlineView(null,+now),null);assert.match(deadlineView('2026-11-30T00:30:00Z',+now).text,/11\/30 09:30（あと 30 分）/);assert.equal(deadlineView('2026-11-30T00:30:00Z',+now).className,'due-soon');assert.equal(deadlineView('2026-11-29T23:59:00Z',+now).className,'overdue');assert.match(deadlineView('2026-11-29T23:59:00Z',+now).text,/期限切れ/);
});

test('open の --request を問いの依頼番号とstale判定に使う',async t=>{
 const {root,args}=await boardFixture(t);await ops.openAsk({...args,request:1});
 const ask=cardOf(await getBoard(root)).asks[0];assert.equal(ask.request,1);
});
test('追加契約の必須項目と型をすべて検証する',async t=>{
 const {root,args}=await boardFixture(t);await ops.openAsk(args);const board=await getBoard(root);
 assert.deepEqual(validateBoard(board),[]);
 const cases=[['protocol',3],['state','unknown'],['openId',1],['deadline','bad'],['rewritten','yes'],['choices',[{id:'1',text:'x',recommended:true}]],['answer',{by:'unknown'}],['canAnswer',1],['answerBlocked',{code:'x',reason:3}]];
 for(const [key,value] of cases){for(const remove of [false,true]){const copy=structuredClone(board),ask=cardOf(copy).asks[0];if(remove)delete ask[key];else ask[key]=value;assert.ok(validateBoard(copy).length,key);}}
 for(const field of ['waiter','leadWorking']){const copy=structuredClone(board);delete cardOf(copy)[field];assert.ok(validateBoard(copy).length,field);}
 for(const field of ['deadline','canAnswer','openId','answerBlocked']){const copy=structuredClone(board);delete copy.turns[0][field];assert.ok(validateBoard(copy).length,field);}
});
test('/api/board も記録を返し、回答 POST の入口を持たない',async t=>{
 const {createApp}=await import('../src/server/app.js');const {root,args}=await boardFixture(t);await ops.openAsk(args);
 const server=createApp({readBoard:()=>getBoard(root),herdr:fakeHerdr});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const url=`http://127.0.0.1:${server.address().port}`;
 const response=await fetch(url+'/api/board');assert.equal(response.status,200);const board=await response.json();assert.deepEqual(validateBoard(board),[]);assert.equal(cardOf(board).asks[0].state,'waiting');
 assert.equal((await fetch(url+'/api/answer',{method:'POST',body:'{}'})).status,404);
});


for(const [name,age,status,session,allowed] of [
 ['未受領',0,'answered','lead-session',true],['受領済み適用中',599999,'acked','lead-session',true],
 ['10分ちょうど',600000,'answered','lead-session',true],['10分超',600001,'answered','lead-session',false],
 ['未来',-1,'answered','lead-session',false],['別の主担当',0,'answered','old-session',false],
 ['適用済み',0,'applied','lead-session',false],['取り下げ',0,'withdrawn','lead-session',false],['壊れた記録',0,'error','lead-session',false],
])test(`待ち受けなしの連続回答: ${name}`,async t=>{
 const {root,dir,args}=await boardFixture(t);await ops.openAsk(args);await writeFile(join(dir,'2.md'),question);await ops.openAsk({...args,ask:2});
 if(status==='withdrawn')await ops.withdrawAsk({...args,reason:'中止'});
 else await ops.putAnswer({...args,choice:1,now:new Date(+now-age)});
 if(['acked','applied'].includes(status))await ops.ackAnswer(args);
 if(status==='applied')await ops.markApplied(args);
 if(status==='error')await writeFile(join(dir,'1.ack.json'),'{');
 if(session!=='lead-session'){const path=join(dir,'1.open.json');const open=JSON.parse(await readFile(path,'utf8'));await writeFile(path,JSON.stringify({...open,session}));}
 const b=buildBoard(await readSources({cosRoot:root,herdr:fakeHerdr}),now,{answerEnabled:true});const ask=cardOf(b).asks.find(a=>a.number===2);
 assert.equal(ask.canAnswer,true);assert.equal(ask.answerBlocked,null);
});

async function recommendedAsk(t){
 const {root,dir,args}=await boardFixture(t);
 const {open}=await ops.openAsk(args);
 const readBoard=async()=>buildBoard(await readSources({cosRoot:root,herdr:fakeHerdr}),now,{answerEnabled:true});
 const {post,send}=await httpFixture(t,{readBoard,answers:{submit:data=>ops.putAnswer({...data,cosRoot:root})}});
 const board=(await send('/api/board',{headers:{'X-CoS-Board-Token':token}})).json();
 const turn=board.turns.find(v=>v.label==='DEMO-101-1'),ask=cardOf(board).asks[0];
 assert.ok(board.canWrite&&turn.canAnswer&&ask.choices[0].recommended);
 return {board,turn,ask,post,dir,open};
}

test('推奨のある回答可能な札にチェック欄を表示しない',async t=>{
 const {board}=await recommendedAsk(t);
 const {nodes}=await showBoard(t,{board});
 assert.match(nodes.turns.textContent,/選ぶ/);
 assert.equal(all(nodes.turns).filter(n=>n.type==='checkbox').length,0);
});

test('未定義の POST は書き込み権限があっても回答を記録しない',async t=>{
 const {post,dir,open}=await recommendedAsk(t);
 const body={items:[{taskId:'DEMO-101',ask:1,choice:1,openId:open.openId}]};
 const unknown=await post('/api/unknown',body);
 const response=await post('/api/answer-batch',body);
 assert.equal(response.status,unknown.status);
 assert.deepEqual(response.json(),unknown.json());
 await assert.rejects(readFile(join(dir,'1.answer.json')),{code:'ENOENT'});
});

test('/api/board は問いと札に個別回答用の項目だけを返す',async t=>{
 const {turn,ask}=await recommendedAsk(t);
 const fields='form paneOnly needsMac subject title question options since openId deadline canAnswer answerBlocked';
 const extra=(value,names)=>Object.keys(value).filter(k=>!(fields+' '+names).split(' ').includes(k));
 assert.deepEqual({
   turn:extra(turn,'leadPaneId permission key ticket prs label kind category taskId summary workspace paneId askFile canFocus direct sinceSource'),
   ask:extra(ask,'file number answered stale request body error protocol state rewritten choices answer')
 },{turn:[],ask:[]});
});

test('件を問いから札へ渡し、件のない札は契約違反にする',async t=>{
 const {root,args,dir}=await boardFixture(t);
 await writeFile(join(dir,'1.md'),question.replace(/^- 件:.*\n/m,'').replace('- 依頼','- 件: 配布の件\n- 依頼'));
 await ops.openAsk(args);
 const board=await getBoard(root);
 assert.deepEqual(validateBoard(board),[]);
 assert.equal(cardOf(board).asks[0].subject,'配布の件');
 assert.equal(board.turns[0].subject,'配布の件');
 delete board.turns[0].subject;
 assert.match(validateBoard(board).join(),/turns.*subject/);
});
