import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,symlink,realpath,utimes,stat,chmod} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createToken} from '../src/io/token.js';
import * as stores from '../src/watch/store.js';
import {setup,waitUntil} from './answer-helpers.js';
import {fixtureDirectory,fakeHerdr} from './helpers.js';

test('トークンはポートごとに保存し別ポートの起動で変わらない',async t=>{
 const {root}=await setup(t),first=await createToken(root,{port:4101});
 assert.equal(await readFile(join(root,'token-4101'),'utf8'),first.token);
 const second=await createToken(root,{port:4102});assert.notEqual(first.token,second.token);
 assert.equal(await readFile(join(root,'token-4101'),'utf8'),first.token);assert.equal(await readFile(join(root,'token-4102'),'utf8'),second.token);
});
test('見張りはルートの実体パスのハッシュを使い、別ルートの印を共有しない',async t=>{
 const {root}=await setup(t),a=join(root,'a'),b=join(root,'b'),alias=join(root,'alias'),state=join(root,'state');await mkdir(a);await mkdir(b);await symlink(a,alias);
 assert.equal(typeof stores.eventDirectory,'function');
 const expected=join(state,'events-'+createHash('sha256').update(await realpath(a)).digest('hex').slice(0,8));
 assert.equal(await stores.eventDirectory(state,a),expected);assert.equal(await stores.eventDirectory(state,alias),expected);
 const first=await stores.createEventStore(state,{cosRoot:a}),second=await stores.createEventStore(state,{cosRoot:b}),same=await stores.createEventStore(state,{cosRoot:alias});
 const batch=await first.saveBatch(['ask:DEMO-1:1:o'],1000);await first.markDone(batch.id,1000);
 assert.equal((await second.readSeen()).size,0);assert.equal((await same.readSeen()).size,1);
});
test('既存 events は既定ルートだけで継続利用し、なければハッシュ別に作る',async t=>{
 const {root}=await setup(t),home=join(root,'home'),cos=join(home,'develop','.cos'),other=join(root,'other'),state=join(root,'state');await mkdir(cos,{recursive:true});await mkdir(other);await mkdir(state);
 assert.equal(typeof stores.eventDirectory,'function');assert.match(await stores.eventDirectory(state,cos,{home}),/events-[0-9a-f]{8}$/);
 await mkdir(join(state,'events'));assert.equal(await stores.eventDirectory(state,cos,{home}),join(state,'events'));assert.notEqual(await stores.eventDirectory(state,other,{home}),join(state,'events'));
});
async function launch(t,fixture,state) {
 const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--notify','none','--cos-root',fixture.root,'--herdr',fakeHerdr,'--skill-path',fileURLToPath(new URL('./fixtures/chief-of-staff.md',import.meta.url))],{env:{...fixture.env,COS_BOARD_STATE_DIR:state}});
 let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const done=once(child,'exit');t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await done;});
 const url=await waitUntil(()=>{if(child.exitCode!==null)throw Error(stderr);return /^http:\/\/127.0.0.1:\d+/m.exec(stdout)?.[0];});return {url,port:new URL(url).port};
}
test('同じstate-dirの2ボードは本物のトークンと一時HTMLをポートごとに分離する',{timeout:10000},async t=>{
 const first=await fixtureDirectory(t),second=await fixtureDirectory(t),state=join(first.directory,'shared');const a=await launch(t,first,state);
 const tokenA=await readFile(join(state,`token-${a.port}`),'utf8'),b=await launch(t,second,state),tokenB=await readFile(join(state,`token-${b.port}`),'utf8');
 assert.notEqual(tokenA,tokenB);assert.equal(await readFile(join(state,`token-${a.port}`),'utf8'),tokenA);
 for(const [server,token] of [[a,tokenA],[b,tokenB]])assert.equal((await(await fetch(server.url+'/api/board',{headers:{'X-CoS-Board-Token':token}})).json()).canWrite,true);
 const oldA=join(state,`open-${a.port}-1111.html`),oldB=join(state,`open-${b.port}-2222.html`);for(const path of [oldA,oldB]){await writeFile(path,'古い');await utimes(path,new Date(0),new Date(0));}
 const cmd=join(state,'open');await writeFile(cmd,'#!/bin/bash\nprintf "%s" "$1" > "$CAPTURE"\n');await chmod(cmd,0o700);
 for(const [server,token] of [[a,tokenA],[b,tokenB]]) {
   const capture=join(state,`capture-${server.port}`),child=spawn(process.execPath,['bin/cos-board-open.js',state,server.url],{env:{...process.env,COS_BOARD_OPEN_CMD:cmd,CAPTURE:capture},stdio:'ignore'}),done=once(child,'exit');
   t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await done;});
   const path=await waitUntil(()=>readFile(capture,'utf8'));assert.match(path,new RegExp(`open-${server.port}-[a-f0-9]+\\.html$`));assert.ok((await readFile(path,'utf8')).includes(token));
   if(server===a){await assert.rejects(stat(oldA),{code:'ENOENT'});assert.ok(await stat(oldB));}
   child.kill();await done;await assert.rejects(stat(path),{code:'ENOENT'});
 }
});
