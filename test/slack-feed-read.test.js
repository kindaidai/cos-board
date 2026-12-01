import test from 'node:test';import assert from 'node:assert/strict';import {mkdir,writeFile,appendFile,symlink} from 'node:fs/promises';import {join} from 'node:path';import {fixtureDirectory} from './helpers.js';import {line} from './slack-fixture.js';import * as io from '../src/io/read-sources.js';
const read=async(...args)=>{assert.equal(typeof io.readSlackFeed,'function','readSlackFeed が必要');return io.readSlackFeed(...args);};
test('Slack missing feed directory is optional',async t=>{const f=await fixtureDirectory(t);assert.deepEqual(await read(f.root),{kind:'missing'});});
test('Slack reads only newest 14 named files in ascending order and invalidates signature on append',async t=>{
 const f=await fixtureDirectory(t),dir=join(f.root,'slack/feed');await mkdir(dir,{recursive:true});for(let n=1;n<=15;n++)await writeFile(join(dir,`2026-11-${String(n).padStart(2,'0')}.jsonl`),line({id:`C0DEMO0001:${n}`})+'\n');await writeFile(join(dir,'notes.jsonl'),line()+'\n');assert.equal(typeof io.createSlackFeedCache,'function');const cache=io.createSlackFeedCache();const a=await read(f.root,{cache});assert.equal(a.records.length,14);assert.equal(a.records[0].id,'C0DEMO0001:2');assert.equal(a.newest,'2026-11-15.jsonl');assert.equal(await read(f.root,{cache}),a);
 await appendFile(join(dir,'2026-11-15.jsonl'),line({id:'C0DEMO0001:new'})+'\n');const b=await read(f.root,{cache});assert.notEqual(b,a);assert.equal(b.records.length,15);
});
test('Slack refuses directory/file symlinks and skips only oversized files',async t=>{
 const f=await fixtureDirectory(t);await symlink(f.directory,join(f.root,'slack'));assert.equal((await read(f.root)).kind,'error');
 const other=await fixtureDirectory(t),dir=join(other.root,'slack/feed');await mkdir(dir,{recursive:true});await writeFile(join(dir,'2026-12-01.jsonl'),line()+'\n');await writeFile(join(dir,'2026-11-30.jsonl'),'x'.repeat(1048577));await symlink(join(dir,'2026-12-01.jsonl'),join(dir,'2026-11-29.jsonl'));const result=await read(other.root);assert.equal(result.records.length,1);assert.equal(result.fileProblems.length,2);
});

test('大きすぎるファイルの理由に cos-root のパスが入らない',async t=>{
 const f=await fixtureDirectory(t),dir=join(f.root,'slack/feed');await mkdir(dir,{recursive:true});await writeFile(join(dir,'2026-11-29.jsonl'),'x'.repeat(1048577));const result=await read(f.root);assert.equal(result.fileProblems.length,1);assert.equal(result.fileProblems[0].file,'2026-11-29.jsonl');assert.ok(!result.fileProblems[0].reason.includes(f.root));assert.equal(result.fileProblems[0].reason,'大きすぎて読めません');
});
