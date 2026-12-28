import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,stat,readdir,mkdir,writeFile,unlink,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const api=await import('../src/io/pane-send-queue.js').catch(()=>null);
const entry={queueId:'22222222-2222-4222-8222-222222222222',version:1,taskId:'DEMO-101',ask:1,openId:'11111111-1111-4111-8111-111111111111',token:'a'.repeat(64),paneId:'wD1:p1',choice:null,note:'非公開',textSha256:'b'.repeat(64),at:'2026-01-01T00:00:00.000Z',expiresAt:'2026-01-02T00:00:00.000Z',via:'local'};
const key='DEMO-101:1:'+entry.openId;
async function setup(t){
 const root=await mkdtemp(join(tmpdir(),'pane-queue-'));t.after(()=>rm(root,{recursive:true,force:true}));
 assert.ok(api,'予約の置き場が必要');
 const directory=api.paneQueueDirectory(root,{cosRoot:root,port:1});
 assert.equal(directory,api.paneQueueDirectory(root,{cosRoot:root+'/.',port:2}));
 assert.notEqual(directory,api.paneQueueDirectory(root,{cosRoot:root+'/other'}));
 const logs=[],open=options=>api.createPaneSendQueue({directory,log:l=>logs.push(l),now:()=>Date.parse(entry.at),...options});
 return {directory,open,logs,owner:join(directory,'owner'),file:join(directory,'DEMO-101.1.'+entry.openId+'.json')};
}
test('予約を非公開で一度だけ作り held は再起動で解除する',async t=>{
 const {directory,file,open}=await setup(t),q=await open();
 assert.equal((await stat(directory)).mode&0o777,0o700);
 const results=await Promise.all([q.add(entry),q.add(entry)]);
 assert.equal(results.filter(r=>r.created).length,1);
 assert.equal((await stat(file)).mode&0o777,0o600);
 q.hold(key);assert.ok(q.entries().get(key).held);await q.close();
 const next=await open();assert.deepEqual(next.entries().get(key),entry);
 await unlink(file);await mkdir(file);await assert.rejects(next.remove(key));assert.ok(next.entries().has(key));
 await rm(file,{recursive:true});await next.remove(key);assert.equal(next.entries().size,0);
});
test('生きた所有者と ps 失敗は保護し、死んだ pid・再利用・破損は取り直す',async t=>{
 const {open,owner,logs}=await setup(t),q=await open();
 assert.equal(await open({ps:async()=>'node cos-board'}),null);
 assert.equal(await open({ps:async()=>{throw Error();}}),null);
 assert.equal(logs.length,2);await q.close();await assert.rejects(stat(owner),{code:'ENOENT'});
 for(const pid of ['broken','2147483647',String(process.pid)]){
  await writeFile(owner,pid);const next=await open({ps:async()=>'other'});assert.ok(next);await next.close();
 }
});
test('期限切れ・壊れた予約・一時ファイルを掃除し安全でない置き場を拒む',async t=>{
 const {directory,open,logs}=await setup(t),q=await open();await q.add(entry);await q.close();
 await writeFile(join(directory,'.tmp-crash'),'非公開');
 await writeFile(join(directory,'DEMO-101.2.'+entry.openId+'.json'),'非公開');
 const next=await open({now:()=>Date.parse(entry.expiresAt)});assert.equal(next.entries().size,0);
 assert.deepEqual(await readdir(directory),['owner']);await next.close();await chmod(directory,0o755);
 assert.equal(await open(),null);assert.doesNotMatch(logs.join(''),/非公開/);
});

test('所有者の同時取得は一つだけ、壊れた UUID は復元しない',async t=>{
 const {open,directory,file}=await setup(t);
 await mkdir(directory,{mode:0o700});
 const bad='-'.repeat(36);
 await writeFile(file.replace(entry.openId,bad),JSON.stringify({...entry,openId:bad}),{mode:0o600});
 const owners=(await Promise.all([open(),open()])).filter(Boolean);
 assert.equal(owners.length,1);assert.equal(owners[0].entries().size,0);
});

test('停止中に期限が切れた予約は起動時に一度だけ通知に回す',async t=>{
 const {open}=await setup(t),q=await open();await q.add(entry);await q.close();
 const expired=[],options={now:()=>Date.parse(entry.expiresAt),onExpired:e=>expired.push(e.taskId)};
 for(let i=0;i<2;i++){const next=await open(options);await next.close();}
 assert.deepEqual(expired,[entry.taskId]);
});

test('pid の確認中に所有者の書き込みが変わったら奪わない',async t=>{
 const {directory,owner,open}=await setup(t);
 await mkdir(directory,{mode:0o700});await writeFile(owner,String(process.pid));
 const q=await open({ps:async()=>{await writeFile(owner,String(process.ppid));return 'other';}});
 assert.equal(q,null);
});
test('止める合図を受けたら、通信が残っていても次のサーバーへ所有者を渡す',async t=>{
 const {spawn}=await import('node:child_process'),{connect}=await import('node:net');
 const {access,cp}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'pane-owner-'));t.after(()=>rm(root,{recursive:true,force:true}));
 await cp('test/fixtures/cos',join(root,'cos'),{recursive:true});
 const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--cos-root',join(root,'cos'),'--herdr','test/fixtures/fake-herdr.js','--notify','none'],{env:{...process.env,COS_BOARD_STATE_DIR:join(root,'state')}});
 t.after(()=>child.kill('SIGKILL'));
 const port=await new Promise((resolve,reject)=>{let out='';child.stdout.on('data',d=>{out+=d;const m=/127\.0\.0\.1:(\d+)/.exec(out);if(m)resolve(Number(m[1]));});child.once('exit',()=>reject(Error('起動できません')));});
 const queue=(await readdir(join(root,'state'))).find(name=>name.startsWith('pane-send-queue-')),owner=join(root,'state',queue,'owner');
 await access(owner);
 // 要求の途中で止めた通信は server.close の完了を妨げる
 const socket=connect(port,'127.0.0.1');t.after(()=>socket.destroy());socket.on('error',()=>{});
 await new Promise(resolve=>socket.once('connect',resolve));socket.write('GET /api/board HTTP/1.1\r\nHost: 127.0.0.1\r\n');
 await new Promise(resolve=>setTimeout(resolve,200));
 child.kill('SIGTERM');
 const gone=async()=>{try{await access(owner);return false;}catch{return true;}};
 for(let i=0;i<60&&!await gone();i++)await new Promise(resolve=>setTimeout(resolve,50));
 assert.equal(await gone(),true);assert.equal(child.exitCode,null);
});
test('3 旧所有者が5秒を超えて残っても実物のボードが予約を受け、盤面に出し、手が空いたら届ける',async t=>{
 const {spawn,execFileSync}=await import('node:child_process');
 const {cp,readFile}=await import('node:fs/promises'),{createHash}=await import('node:crypto');
 const {paneSendText}=await import('../public/pane-send-text.js');
 const root=await mkdtemp(join(tmpdir(),'pane-real-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const cos=join(root,'cos'),state=join(root,'state'),agentsFile=join(root,'agents.json'),calls=join(root,'calls'),herdr=join(root,'herdr.sh');
 await cp('test/fixtures/cos',cos,{recursive:true});
 const agents=JSON.parse(await readFile('test/fixtures/agents.json','utf8')),lead=agents.result.agents.find(a=>a.name==='DEMO-101');
 lead.agent_session='fixture-demo-session';
 const set=status=>{lead.agent_status=status;return writeFile(agentsFile,JSON.stringify(agents));};
 await set('working');await writeFile(calls,'');
 await writeFile(herdr,`#!/bin/bash\nexport FAKE_HERDR_AGENTS="$(cat '${agentsFile}')" FAKE_HERDR_CALLS='${calls}'\nexec '${process.execPath}' '${process.cwd()}/test/fixtures/fake-herdr.js' "$@"\n`);await chmod(herdr,0o755);
 await mkdir(join(cos,'tasks/DEMO-101/ask'),{recursive:true});
 await writeFile(join(cos,'tasks/DEMO-101/ask/1.md'),'# ask/1 表示\n- 件: 表示の相談\n- 依頼: 1\n- 本人: pane\n## 問い\nどちらにしますか？\n## 選択肢\n1. 一覧（推奨）\n2. カード\n');
 execFileSync(process.execPath,['bin/cos-answer.js','--cos-root',cos,'open','DEMO-101','1'],{env:{...process.env,CLAUDE_CODE_SESSION_ID:'fixture-demo-session'}});
 const directory=api.paneQueueDirectory(state,{cosRoot:cos}),owner=join(directory,'owner');
 await mkdir(directory,{recursive:true,mode:0o700});
 const old=spawn(process.execPath,['-e','setInterval(()=>{},10000)','cos-board']);
 t.after(()=>old.kill());await writeFile(owner,String(old.pid),{mode:0o600});
 const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--cos-root',cos,'--herdr',herdr,'--notify','none'],{env:{...process.env,COS_BOARD_STATE_DIR:state}});
 t.after(()=>child.kill('SIGKILL'));
 const base=await new Promise((resolve,reject)=>{let out='';child.stdout.on('data',d=>{out+=d;const m=/http:\/\/127\.0\.0\.1:\d+/.exec(out);if(m)resolve(m[0]);});child.once('exit',()=>reject(Error('起動できません')));});
 const read=async()=>{const board=await (await fetch(base+'/api/board')).json();return [...board.drafts,...board.columns.flatMap(c=>c.cards)].find(c=>c.id==='DEMO-101').asks[0];};
 assert.equal((await read()).paneSend.queueable,false);
 await new Promise(resolve=>setTimeout(resolve,5500));
 assert.equal(await readFile(owner,'utf8'),String(old.pid));await unlink(owner);
 for(let i=0;i<70&&!await stat(owner).catch(()=>false);i++)await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(await readFile(owner,'utf8').catch(()=>null),String(child.pid));
 const ask=await read();assert.equal(ask.paneSend.sendable,true);assert.equal(ask.paneSend.queueable,true);
 const token=(await readFile(join(state,'token-'+new URL(base).port),'utf8')).trim(),data={taskId:'DEMO-101',ask:1,token:ask.paneSend.token,choice:2,note:''};
 const response=await fetch(base+'/api/pane-send',{method:'POST',headers:{'Content-Type':'application/json',Origin:base,'X-Cos-Board-Token':token},body:JSON.stringify({...data,text:paneSendText({...ask,...data})})});
 assert.equal(response.status,202,await response.text());
 assert.ok((await read()).paneSend.queued);
 const prompts=async()=>(await readFile(calls,'utf8')).split('\n').filter(line=>line.startsWith('["agent","prompt"')).length;
 assert.equal(await prompts(),0);
 await set('idle');
 for(let i=0;i<200&&!await prompts();i++)await new Promise(resolve=>setTimeout(resolve,100));
 await new Promise(resolve=>setTimeout(resolve,500));
 assert.equal(await prompts(),1);assert.equal((await read()).paneSend.queued,null);
});

test('8 壊れた予約と権限違いは件数だけを一行記録',async t=>{
 const {open,directory,logs,file}=await setup(t),q=await open();await writeFile(file,JSON.stringify(entry));await q.close();
 await chmod(file,0o644);await writeFile(join(directory,'bad.json'),'非公開',{mode:0o600});
 const next=await open();await next.close();
 assert.equal(logs.length,1);assert.match(logs[0],/2件/);assert.doesNotMatch(logs[0],/非公開/);
});

test('1 更新前の予約にも再起動で変わらない queueId を付ける',async t=>{
 const {open,file}=await setup(t),q=await open();await q.close();
 const {queueId,...legacy}=entry;await writeFile(file,JSON.stringify(legacy),{mode:0o600});
 const restored=await open(),id=restored.entries().get(key)?.queueId;
 assert.equal(typeof id,'string');await restored.close();
 const next=await open();assert.equal(next.entries().get(key).queueId,id);await next.close();
});

test('8 引き継ぎ時はディスクの sent と古い unknown を巡回前に処理する',async t=>{
 const {createPaneSendLedger}=await import('../src/io/pane-send-ledger.js');
 const {open,directory}=await setup(t),q=await open(),ledgerDir=join(directory,'sends');
 const ledger=await createPaneSendLedger({directory:ledgerDir}),other=await createPaneSendLedger({directory:ledgerDir});
 for(const ask of [1,2]){
  await q.add({...entry,ask});await other.claim({taskId:entry.taskId,ask,openId:entry.openId,at:entry.at});
 }
 await other.settle(key,{moved:true});await q.close();
 const drops=[],next=await open({ledger,now:()=>Date.parse(entry.at)+30001,onUnknown:e=>drops.push(e.ask)});
 assert.equal(next.entries().size,0);assert.deepEqual(drops,[2]);await next.close();
});

test('3 再取得の成功時だけ盤面を作り直し、終了中に取れた所有者は解除する',async t=>{
 const {createPaneQueuePoller}=await import('../src/server/pane-send.js');
 const {open,owner}=await setup(t);
 let reads=0;
 const answers={retryPaneQueue:async()=>null};
 const poller=()=>createPaneQueuePoller({answers,refresh:async()=>{reads++;},invalidate(){},log(){}},5000);
 const first=poller();await first.tick();assert.equal(reads,0);
 answers.retryPaneQueue=open;await first.tick();await first.stop();await answers.paneQueue.close();
 assert.equal(reads,1);
 answers.paneQueue=null;
 const second=poller(),running=second.tick();await second.stop();await running;
 await assert.rejects(stat(owner),{code:'ENOENT'});assert.equal(reads,1);
});

test('3 生きた所有者だけを再取得対象とし安全でない置き場は除外する',async t=>{
 const {open,directory}=await setup(t),q=await open();let busy=0;
 const onBusy=()=>busy++;
 assert.equal(await open({onBusy}),null);await q.close();
 await chmod(directory,0o755);assert.equal(await open({onBusy}),null);
 assert.equal(busy,1);
});

for(const operation of ['add','remove'])test('終了時に実行中の操作を待って所有者を外す '+operation,async t=>{
 const {open}=await setup(t),q=await open();
 if(operation==='remove')await q.add(entry);
 const order=[];
 const work=(operation==='add'?q.add(entry):q.remove(key)).then(()=>order.push('work'));
 const closing=q.close().then(()=>order.push('close'));
 const late=q.add({...entry,ask:2}).catch(e=>e);
 await Promise.all([work,closing]);assert.deepEqual(order,['work','close']);
 assert.equal((await late).code,'queue_stopping');
 const next=await open();assert.equal(next.entries().size,operation==='add'?1:0);await next.close();
});

for(const change of ['消失','交代'])test('取得中の所有者の'+change+'は次回再試行する',async t=>{
 const {open,owner,directory}=await setup(t);let busy=0;
 await mkdir(directory,{mode:0o700});await writeFile(owner,String(process.pid));
 const q=await open({onBusy:()=>busy++,ps:async()=>{
  if(change==='消失')await unlink(owner);else await writeFile(owner,'broken');
  return 'other';
 }});
 assert.equal(q,null);assert.equal(busy,1);
 const next=await open();assert.ok(next);await next.close();
});

test('起動時に別の文が送信済みなら一度だけ失効を知らせる',async t=>{
 const {open}=await setup(t),q=await open();await q.add(entry);await q.close();
 const drops=[],options={ledger:{reload:async()=>({state:'sent',textSha256:'c'.repeat(64)})},onSentMismatch:e=>drops.push(e.queueId)};
 for(let i=0;i<2;i++){const next=await open(options);assert.equal(next.entries().size,0);await next.close();}
 assert.deepEqual(drops,[entry.queueId]);
});
