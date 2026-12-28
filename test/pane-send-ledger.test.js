import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile,writeFile,symlink,readdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
const api=await import('../src/io/pane-send-ledger.js').catch(()=>null);
const entry={taskId:'DEMO-101',ask:1,openId:'11111111-1111-4111-8111-111111111111',paneId:'wD1:p1',workspaceId:'wD1',textSha256:'a'.repeat(64),at:new Date().toISOString()};const key=`${entry.taskId}:1:${entry.openId}`;
test('永続claimは排他、再起動・破損は再送不可、未送信だけrelease',async t=>{
 assert.ok(api);const root=await mkdtemp(join(tmpdir(),'pane-ledger-'));t.after(()=>rm(root,{recursive:true,force:true}));const directory=join(root,'ledger');const a=await api.createPaneSendLedger({directory}),b=await api.createPaneSendLedger({directory});
 const results=await Promise.all([a.claim(entry),b.claim(entry)]);assert.equal(results.filter(r=>r.created).length,1);
 const c=await api.createPaneSendLedger({directory});assert.equal(c.entries().get(key).state,'unknown');await c.settle(key,{state:'sent',moved:true});assert.equal((await api.createPaneSendLedger({directory})).entries().get(key).state,'sent');
 await c.release(key);assert.equal((await c.claim(entry)).created,true);await writeFile(join(directory,(await readdir(directory)).find(n=>n.endsWith('.json'))),'{');assert.equal((await api.createPaneSendLedger({directory})).entries().get(key).state,'unknown');
 const alias=join(root,'alias');await symlink(directory,alias);assert.equal(await api.createPaneSendLedger({directory:alias}),null);
});

test('9 台帳が壊れても unknown の開始時刻を延ばさず、sent は忘れない',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'pane-reload-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const ledger=await api.createPaneSendLedger({directory}),file=join(directory,entry.taskId+'.1.'+entry.openId+'.json');
 const at='2026-01-01T00:00:00.000Z';
 await ledger.claim({...entry,at});await writeFile(file,'{');
 assert.equal((await ledger.reload(entry)).at,at);
 await ledger.settle(key,{moved:true});await rm(file);
 assert.equal((await ledger.reload(entry))?.state,'sent');
});

async function rounds(t){
 const directory=await mkdtemp(join(tmpdir(),'pane-rounds-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const restart=()=>api.createPaneSendLedger({directory});
 const file=n=>join(directory,key.replaceAll(':','.')+(n===1?'':'.r'+n)+'.json');
 return {directory,restart,file,a:await restart()};
}
const first={...entry,choice:null},second={...first,round:2,textSha256:'b'.repeat(64)};
test('続送の排他と再起動',async t=>{
 const {a,restart,directory}=await rounds(t);
 await a.claim(first);await a.settle(key,{moved:true});
 const b=await restart(),results=await Promise.all([a.claim(second),b.claim(second)]);
 assert.equal(results.filter(r=>r.created).length,1);
 const names=await readdir(directory);
 assert.ok(names.some(n=>n.endsWith('.r2.json')));
 assert.equal(names.filter(n=>/^(.+)\.([1-9]\d{0,3})\.([a-f0-9-]{36})\.json$/.test(n)).length,1);
 const record=(await restart()).entries().get(key);
 assert.equal(record.round,2);assert.equal(record.state,'unknown');
});
test('続送の前提と旧記録',async t=>{
 for(const [input,moved] of [[entry,true],[{...first,choice:1},true],[first,false],[first,null]]){
  const {a,restart}=await rounds(t);
  await a.claim(input);if(moved!==null)await a.settle(key,{moved});
  const b=await restart();
  assert.equal((await b.claim(second)).created,false);
  assert.equal(b.entries().get(key).round,1);
  if(input===entry)assert.ok(!Object.hasOwn(b.entries().get(key),'choice'));
 }
});
for(const action of ['release','settle'])test('別台帳の続送 '+action,async t=>{
 const {a,restart}=await rounds(t);
 await a.claim(first);await a.settle(key,{moved:true});
 await a.claim(second);const b=await restart();
 assert.equal(b.entries().get(key).state,'unknown');
 await a[action](key,{moved:true});
 const record=await b.reload(entry);
 assert.equal(record.state,'sent');assert.equal(record.round,action==='release'?1:2);
 assert.deepEqual(record.sentHashes,action==='release'?[first.textSha256]:[first.textSha256,second.textSha256]);
 assert.deepEqual(a.entries().get(key),record);
 if(action==='release')assert.ok((await b.claim(second)).created);
});
for(const damage of ['消失','破損','途中欠落','初回欠落','回違い','キー違い','未確定の消失'])test('続送拒否 '+damage,async t=>{
 const {a,file,restart}=await rounds(t);
 for(const round of [1,2,3]){
  assert.ok((await a.claim({...first,round,textSha256:String(round).repeat(64)})).created);
  if(round!==3||damage!=='未確定の消失')await a.settle(key,{moved:true});
 }
 const b=await restart();
 if(damage.endsWith('消失'))await rm(file(3));
 else if(damage.endsWith('欠落'))await rm(file(damage==='途中欠落'?2:1));
 else await writeFile(file(3),damage==='破損'?'{':JSON.stringify({...first,state:'sent',moved:true,round:damage==='回違い'?2:3,ask:damage==='キー違い'?2:1}));
 const record=await b.reload(entry);
 assert.equal(record.round,3);assert.equal(record.state,'unknown');
 assert.equal((await b.claim({...first,round:4})).created,false);
 if(!damage.endsWith('消失'))assert.equal((await restart()).entries().get(key).state,'unknown');
});

test('初回の消失を再読しても未送信に戻さない',async t=>{
 const {a,file}=await rounds(t);
 await a.claim(first);await a.settle(key,{moved:true});await rm(file(1));
 for(let i=0;i<3;i++)assert.equal((await a.reload(entry))?.state,'unknown');
 assert.equal((await a.claim(first)).created,false);
});

test('文の SHA-256 が文字列でない記録は、送ったか不明とみなす',async t=>{
 const {a,file,restart}=await rounds(t);
 await a.claim(first);await a.settle(key,{moved:true});
 const record=JSON.parse(await readFile(file(1),'utf8'));
 await writeFile(file(1),JSON.stringify({...record,textSha256:[record.textSha256]}));
 const b=await restart();
 assert.equal(b.entries().get(key).state,'unknown');
 assert.equal((await b.claim({...first,round:2})).created,false);
});
