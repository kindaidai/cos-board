import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,stat,symlink,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {setup} from './answer-helpers.js';
const module=await import('../src/watch/store.js').catch(()=>null);
async function fixture(t){const {root}=await setup(t);assert.ok(module,'store module');const state=join(root,'state');return {root,state,store:await module.createEventStore(state)};}
test('batchとdoneを0600で保存し、複数のdoneを統合する',async t=>{
 const {state,store}=await fixture(t);const a=await store.saveBatch(['ask:DEMO-101:1:o'],1000),b=await store.saveBatch(['report:DEMO-101:2:t'],1001);
 await Promise.all([store.markDone(a.id,2000),store.markDone(b.id,3000)]);
 const seen=await store.readSeen();assert.equal(seen.get('ask:DEMO-101:1:o'),2000);assert.equal(seen.get('report:DEMO-101:2:t'),3000);
 const names=await readdir(join(state,'events'));assert.deepEqual(names.sort(),[`done-${a.id}`,`done-${b.id}`].sort());
 for(const name of names){assert.equal((await stat(join(state,'events',name))).mode&0o777,0o600);const text=await readFile(join(state,'events',name),'utf8');assert.ok(!text.includes('秘密'));}
 assert.equal((await stat(join(state,'events'))).mode&0o777,0o700);
});
test('doneの再指定は冪等、無い控えは警告で続け、不正なIDは拒否する',async t=>{
 const {store}=await fixture(t);const a=await store.saveBatch(['ask:DEMO-101:1:o'],1000);assert.equal((await store.markDone(a.id,2000)).ok,true);assert.equal((await store.markDone(a.id,3000)).ok,true);assert.equal((await store.readSeen()).get('ask:DEMO-101:1:o'),2000);
 assert.equal((await store.markDone('ffffffff',3000)).ok,false);await assert.rejects(store.markDone('../escape',3000));
});
test('同時に控えを確認しても鍵を失わず、新しい控え100件を残す',async t=>{
 const {state,store}=await fixture(t);const batches=await Promise.all(Array.from({length:105},(_,i)=>store.saveBatch([`ask:DEMO-101:${i}:o`],i)));
 await store.pruneBatches();assert.equal((await readdir(join(state,'events'))).filter(n=>n.startsWith('batch-')).length,100);
 const latest=await store.latest();assert.equal(latest.emittedAt,new Date(104).toISOString());
 await Promise.all(batches.slice(-20).map(b=>store.markDone(b.id,1000)));assert.equal((await store.readSeen()).size,20);
 await store.pruneDone(new Set(['DEMO-101']));assert.equal((await store.readSeen()).size,20);await store.pruneDone(new Set());assert.equal((await store.readSeen()).size,0);
});
test('stateとeventsのsymlinkを拒否する',async t=>{
 const {root}=await setup(t);assert.ok(module);await mkdir(join(root,'real'));await symlink(join(root,'real'),join(root,'link'));await assert.rejects(module.createEventStore(join(root,'link')));
 await mkdir(join(root,'state'));await symlink(join(root,'real'),join(root,'state','events'));await assert.rejects(module.createEventStore(join(root,'state')));
});

test('同じタスクのdoneを200件以内に集約し、鍵と確認回数を失わない',async t=>{
 const {state,store}=await fixture(t);
 for(let i=0;i<205;i++){const b=await store.saveBatch([`ask:DEMO-101:${i}:o`,'answer:DEMO-101:1:a'],i);await store.markDone(b.id,i+1);}
 const names=(await readdir(join(state,'events'))).filter(n=>n.startsWith('done-'));assert.ok(names.length<=200,`done files: ${names.length}`);
 const seen=await store.readSeen();assert.equal(seen.size,206);assert.equal(seen.get('ask:DEMO-101:0:o'),1);
 const details=await store.readSeenDetails();assert.deepEqual(details.get('answer:DEMO-101:1:a'),{at:205,count:205});
});
test('doneの内容はmtimeが変わらなければ再読しない',async t=>{
 const {store}=await fixture(t),b=await store.saveBatch(['ask:DEMO-101:1:o'],1);await store.markDone(b.id,2);await store.readSeen();
 const fs=await import('node:fs/promises'),{syncBuiltinESMExports}=await import('node:module');const original=fs.default.open;let reads=0;t.mock.method(fs.default,'open',(...args)=>{reads++;return original(...args);});syncBuiltinESMExports();t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
 await store.readSeen();assert.equal(reads,0);
});

test('別の見張りが同時に集約しても鍵と回数を失わない',async t=>{
 const {state,store}=await fixture(t);const other=await module.createEventStore(state);
 for(let i=0;i<199;i++){const b=await store.saveBatch([`ask:DEMO-101:${i}:o`],i);await store.markDone(b.id,i+1);}
 const extra=await Promise.all(Array.from({length:6},(_,i)=>store.saveBatch([`ask:DEMO-101:${199+i}:o`,'answer:DEMO-101:1:a'],300+i)));
 await Promise.all(extra.map((b,i)=>(i%2?store:other).markDone(b.id,400+i)));
 assert.equal((await store.readSeen()).size,206);assert.equal((await store.readSeenDetails()).get('answer:DEMO-101:1:a').count,6);
 assert.ok((await readdir(join(state,'events'))).filter(n=>n.startsWith('done-')).length<=200);
});
