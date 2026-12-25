import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,stat,readdir,mkdir,writeFile,unlink,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const api=await import('../src/io/pane-send-queue.js').catch(()=>null);
const entry={version:1,taskId:'DEMO-101',ask:1,openId:'11111111-1111-4111-8111-111111111111',token:'a'.repeat(64),paneId:'wD1:p1',choice:null,note:'非公開',textSha256:'b'.repeat(64),at:'2026-01-01T00:00:00.000Z',expiresAt:'2026-01-02T00:00:00.000Z',via:'local'};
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
