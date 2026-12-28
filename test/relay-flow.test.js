import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,rename,symlink} from 'node:fs/promises';
import {setup,heading,ledger} from './relay-helper.js';
import {readSnapshot} from '../src/watch/read-snapshot.js';
import {items} from '../src/watch/items.js';
import {runEvents} from '../src/watch/run.js';
import {readCheckExtras} from '../src/check/read-extras.js';
import {readSources} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {validateBoard} from '../src/contract.js';
import {runChecks} from '../src/check/checks.js';
import {runCheck} from '../src/check/run.js';

async function board(f,time){
 const extras=await readCheckExtras(f);
 return buildBoard(await readSources(f),new Date(time),{check:{extras}});
}
const open=b=>b.checks.filter(r=>r.kind==='relay-open');
const unreadable=b=>b.checks.filter(r=>r.kind==='unreadable'&&r.id==='relay');

test('note → 知らせ → relay → --done → 15 分超 → 送信済み → done で消える',async t=>{
 const f=await setup(t),text='bar へ秘密を渡してほしい';
 const r=f.report('foo','1','note',text);
 assert.equal(r.status,0,r.stderr);
 assert.match(r.stderr,/知らせ: .*foo\/relay\/1/);
 const {at}=await f.get('relay/foo.1.json'),time=Date.parse(at);
 assert.equal(items(await readSnapshot(f),time)[0].key,'relay:foo:1:'+at);
 const events=async done=>{
  const controller=new AbortController();
  return runEvents({...f,done,signal:controller.signal,settleMs:1,intervalMs:2,batchCooldownMs:0},
   {sleep:async ms=>{if(ms===2)controller.abort();}});
 };
 const first=await events([]);
 assert.equal(first.code,0,first.stderr);
 assert.equal(first.stdout.split('\n')[0],'relay\tfoo\t1\t-\t'+text);
 const ack=await events([first.stdout.match(/batch\t(\w+)/)[1]]);
 assert.equal(ack.code,0,ack.stderr);
 assert.equal(ack.stdout,'');
 assert.deepEqual(open(await board(f,time+900000)),[]);
 const check=()=>runCheck({...f,commandOf:async()=>'node cos-events'},{now:()=>time+900001,sleep:async()=>{},readConfig:async()=>({})});
 const before=await check();
 assert.match(before.stdout,/relay-open\tfoo\/relay\/1\t頼みに見える報告（通し番号 1）/);
 assert.doesNotMatch(before.stdout,/秘密/);
 await f.put('tasks/bar/brief.md',heading+'foo/relay/1');
 await f.state('bar','送信済み');
 assert.equal(f.relay('done','foo','1','bar:1').status,0);
 const after=await check();
 assert.notEqual(after.code,2,after.stdout);
 assert.doesNotMatch(after.stdout,/relay-open/);
});

test('送り元を archive に移し台帳から消しても relay-open は残り events からは消える',async t=>{
 const f=await setup(t);
 f.report('foo','1','relay','bar,cos','秘密');
 await mkdir(f.path('archive/tasks'),{recursive:true});
 await rename(f.path('tasks/foo'),f.path('archive/tasks/foo'));
 await f.put('ledger.md',ledger);
 const b=await board(f,Date.now()+960000);
 assert.equal(open(b)[0].id,'foo/relay/1');
 assert.match(open(b)[0].message,/宛先 bar、cos.*送り元は台帳にありません/);
 assert.doesNotMatch(open(b)[0].message,/秘密/);
 assert.deepEqual(items(await readSnapshot(f),Date.now()),[]);
});

test('閉じた名前で events は読み飛ばし、破損は帯と検査に残り、閉じ直すと両方消える',async t=>{
 const f=await setup(t),time=Date.now()+960000;
 f.report('foo','1','relay','cos','秘密');
 await f.put('relay/foo.1.closed.json','{}');
 await f.put('relay/foo.2.json','{}');
 const cache=new Map();
 assert.deepEqual((await readSnapshot({...f,relayCache:cache})).relays,[]);
 assert.equal(cache.size,0);
 const b=await board(f,time);
 assert.equal(open(b).length,1);
 assert.match(unreadable(b)[0].message,/foo\.1\.closed\.json（ほか 1 件）/);
 assert.ok(b.alerts.some(a=>a.message.includes('中継の記録')));
 for(const n of ['1','2'])assert.equal(f.relay('drop','foo',n,'破損').status,0);
 const fixed=await board(f,time);
 assert.deepEqual([...open(fixed),...unreadable(fixed)],[]);
});

test('置き場が読めなくても events は動き、check は unreadable だけで知らせる',async t=>{
 const f=await setup(t);
 await symlink(f.path('tasks'),f.path('relay'));
 assert.deepEqual((await readSnapshot(f)).relays,[]);
 const b=await board(f,Date.now());
 assert.equal(unreadable(b)[0].message,'中継の置き場を読めません');
 assert.ok(!b.checks.some(r=>r.kind==='check-error'));
});

test('30 分超の未送信と relay-open をボード契約が受け付ける',async t=>{
 const f=await setup(t);
 f.report('foo','1','relay','cos','秘密');
 await f.state('foo','未送信');
 await f.put('tasks/foo/brief.md',heading+'秘密');
 const time=new Date(2026,0,1,0,30).getTime();
 const pending=b=>b.checks.filter(r=>r.kind==='request-unsent');
 assert.deepEqual(pending(await board(f,time)),[]);
 assert.match(pending(await board(f,time+1))[0].message,/依頼 1 が 30 分、未送信/);
 const b=await board(f,Math.max(time+1,Date.now()+960000));
 assert.equal(pending(b).length+open(b).length,2);
 assert.deepEqual(validateBoard(b),[]);
});

test('relays 省略可。下書き・見出しなしを除き、最小番号の送信中だけ受領の有無を案内',async t=>{
 const extras=await readCheckExtras(await setup(t));
 delete extras.relays;
 const task={id:'foo',stateTrusted:true,reportsReadable:true,requests:[3,1,2].map(number=>({number,delivery:'送信中'})),
  briefText:heading.replace('依頼 1','依頼 2')+heading.replace('依頼 1','依頼 3')};
 const check=(reports,draft=false)=>runChecks({extras,tasks:[{...task,reports,draft}],now:new Date(2026,0,2),ledger:{value:{rows:[]},errors:[]},herdr:{ok:true}});
 assert.deepEqual(check([],true),[]);
 const absent=check([{request:3,text:'秘密'}]);
 assert.equal(absent.length,1);
 assert.match(absent[0].message,/依頼 2 .*画面/);
 assert.match(check([{request:2,state:'working',text:'絵本を整理中'}])[0].message,/受領の報告/);
});

for(const [delivery,brief,reason] of [
 ['未送信',heading.replace('01-01','02-30'),'見出しの時刻を読めません'],
 ['送信中',heading+heading,'見出しが複数あります'],
])test(delivery+'の見出しの不備は30分待たずに知らせる',async t=>{
 const f=await setup(t);
 await f.state('foo',delivery);
 await f.put('tasks/foo/brief.md',brief);
 const checks=(await board(f,new Date(2026,0,1,0,1))).checks.filter(r=>r.kind==='request-unsent');
 assert.deepEqual(checks.map(r=>r.message),['依頼 1 は'+delivery+'ですが、brief.md の'+reason+'。見出しを直してください']);
});

test('送信中の note だけでは受領とみなさない',async t=>{
 const f=await setup(t);
 await f.state('foo','送信中');
 await f.put('tasks/foo/brief.md',heading);
 assert.equal(f.report('foo','1','note','花壇は南向き').status,0);
 const message=async()=>(await board(f,new Date(2026,0,2))).checks.find(r=>r.kind==='request-unsent').message;
 assert.match(await message(),/主担当の画面/);
 assert.equal(f.report('foo','1','working','花壇を耕しています').status,0);
 assert.match(await message(),/受領の報告/);
});
