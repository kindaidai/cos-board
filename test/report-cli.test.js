import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,utimes} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
async function setup(t){const home=await mkdtemp(join(tmpdir(),'report-cli-'));t.after(()=>rm(home,{recursive:true,force:true}));const dir=join(home,'develop/.cos/tasks/DEMO-101');await mkdir(dir,{recursive:true});await writeFile(join(dir,'lead'),'lead-session\n');return {home,dir};}
function run(home,args,command=process.execPath,session='lead-session'){return new Promise((resolve,reject)=>{const child=spawn(command,command===process.execPath?['bin/cos-report.js',...args]:args,{env:{...process.env,HOME:home,CLAUDE_CODE_SESSION_ID:session,TZ:'Asia/Tokyo'}});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));});}
test('20 concurrent CLI writers allocate exactly 1 through 20',async t=>{const {home,dir}=await setup(t);const results=await Promise.all(Array.from({length:20},(_,i)=>run(home,['DEMO-101','1','working',`進行 ${i}`])));for(const r of results)assert.equal(r.code,0,r.stderr);const rows=(await readFile(join(dir,'report.log'),'utf8')).trim().split('\n');assert.deepEqual(rows.map(r=>Number(r.split('\t')[0])),Array.from({length:20},(_,i)=>i+1));assert.match(rows[0],/\t\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+0900\t/);});
test('CLI usage, fixed HOME location, lead errors and wrapper symlink',async t=>{const {home,dir}=await setup(t);assert.equal((await run(home,['--cos-root','/tmp'])).code,2);assert.equal((await run(home,['show','1','note','本文'])).code,2);assert.equal((await run(home,['DEMO-101','1','working','進行'],undefined,'other')).code,4);await rm(join(dir,'lead'));assert.equal((await run(home,['DEMO-101','1','working','進行'])).code,3);const link=join(home,'cos-report');await symlink(resolve('bin/cos-report'),link);const r=await run(home,['show'],link);assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/DEMO-101（報告なし）/);});

test('20 writers reclaim a stale lock without removing another writer lock',async t=>{
 const {home,dir}=await setup(t);const path=join(dir,'.report.lock');await writeFile(path,'stale');await utimes(path,new Date(0),new Date(0));
 const results=await Promise.all(Array.from({length:20},()=>run(home,['DEMO-101','1','note','メモ'])));for(const r of results)assert.equal(r.code,0,r.stderr);
 const rows=(await readFile(join(dir,'report.log'),'utf8')).trim().split('\n');assert.deepEqual(rows.map(row=>Number(row.split('\t')[0])),Array.from({length:20},(_,i)=>i+1));
 await assert.rejects(readFile(path),{code:'ENOENT'});await assert.rejects(readFile(path+'.reclaim'),{code:'ENOENT'});
});
