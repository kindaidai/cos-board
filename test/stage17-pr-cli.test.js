import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fixtureDirectory,fakeHerdr,readCalls} from './helpers.js';
import {parseOptions} from '../src/io/options.js';
import {createApp} from '../src/server/app.js';
async function start(t,mode='ok',off=false){
 const f=await fixtureDirectory(t),config=join(f.directory,'config.json'),calls=join(f.directory,'gh-calls');
 await writeFile(config,JSON.stringify({prRepos:{backend:'https://github.com/example/demo-backend/pull/'}}));
 const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--cos-root',f.root,'--herdr',fakeHerdr,'--answers','off','--notify','none','--gh',off?'none':new URL('./fixtures/fake-gh.js',import.meta.url).pathname],{env:{...f.env,COS_BOARD_CONFIG:config,FAKE_GH_CALLS:calls,FAKE_GH_MODE:mode}});
 let stderr='';child.stderr.on('data',d=>stderr+=d);
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}});
 const url=await new Promise((resolve,reject)=>{let output='';child.stdout.on('data',d=>{output+=d;if(output.includes('\n'))resolve(output.split('\n')[0]);});child.once('exit',code=>reject(Error(`exit ${code}: ${stderr}`)));});
 return {url,calls};
}
test('gh options expand paths without changing defaults',()=>{assert.equal(parseOptions(['--gh','~/fake'],'/home/test').ghPath,'/home/test/fake');assert.equal(Object.hasOwn(parseOptions([]),'ghPath'),false);});
test('CLI changes loading to ok through HTTP using fake gh', {timeout:10000},async t=>{
 const f=await start(t);const first=await(await fetch(f.url+'/api/board')).json();assert.equal(first.prStages[0].read,'loading');
 let latest;for(let i=0;i<25;i++){await new Promise(r=>setTimeout(r,100));latest=await(await fetch(f.url+'/api/board')).json();if(latest.prStages[0].read==='ok')break;}
 assert.equal(latest.prStages[0].read,'ok');assert.equal((await readCalls(f.calls)).length,1);
 console.log('PR stage HTTP evidence:',JSON.stringify({first:first.prStages[0],next:latest.prStages[0]}));
});
test('disabled gh and failed gh keep HTTP successful', {timeout:10000},async t=>{
 for(const [mode,off,want] of [['ok',true,'off'],['auth',false,'error']]){
  const f=await start(t,mode,off);let board;
  for(let i=0;i<20;i++){const r=await fetch(f.url+'/api/board');assert.equal(r.status,200);board=await r.json();if(board.prStages[0].read===want)break;await new Promise(r=>setTimeout(r,100));}
  assert.equal(board.prStages[0].read,want);
 }
});
test('onBoard runs only for HTTP and exceptions cannot break the response',async t=>{
 let calls=0;const app=createApp({readBoard:()=>({alerts:[],prStages:[]}),onBoard:()=>{calls++;throw Error('oops');}});
 app.listen(0,'127.0.0.1');await once(app,'listening');t.after(()=>new Promise(r=>app.close(r)));
 await app.board();assert.equal(calls,0);assert.equal((await fetch(`http://127.0.0.1:${app.address().port}/api/board`)).status,200);assert.equal(calls,1);
});
