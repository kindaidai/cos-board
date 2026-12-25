import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,writeFile,symlink,readdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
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
