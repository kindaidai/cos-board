import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {readSources} from '../src/io/read-sources.js';
import {createHerdr} from '../src/io/herdr-cli.js';
import {createScreenCache} from '../src/io/screen-cache.js';
import {buildBoard} from '../src/judge/build-board.js';
import {validateBoard} from '../src/contract.js';
import {fixtureDirectory,fakeHerdr,readCalls} from './helpers.js';
import {permissionScreen} from './permission-fixture.js';
async function setup(t){
 const f=await fixtureDirectory(t);
 const agents=JSON.parse(await readFile(new URL('./fixtures/agents.json',import.meta.url),'utf8')).result.agents;
 for(const a of agents)a.agent_status='blocked';
 const env={...f.env,FAKE_HERDR_SCREEN:permissionScreen(),FAKE_HERDR_AGENTS:JSON.stringify({result:{agents}})};
 const screenCache=createScreenCache(),herdr=createHerdr({path:fakeHerdr,env});
 const read=now=>readSources({cosRoot:f.root,herdr,screenCache,now:new Date(now??0)});
 return {...f,agents,env,read};
}
test('台帳とCoSは200行を読み、全文の契約をturnに載せる',async t=>{
 const f=await setup(t),sources=await f.read();
 assert.equal(sources.permissionScreens?.['w1AV:p1']?.stdout,f.env.FAKE_HERDR_SCREEN+'\n');
 const calls=(await readCalls(f.calls)).filter(c=>c[1]==='read');assert.equal(calls.length,4);assert.ok(calls.every(c=>c[6]==='200'));
 const board=buildBoard(sources,new Date(0));assert.deepEqual(validateBoard(board),[]);
 for(const turn of board.turns.filter(t=>t.kind==='permission')){assert.equal(turn.permission.readable,true);assert.equal(turn.permission.command.length,2);}
 const cos=board.turns.find(t=>t.paneId==='w1BA:p1');assert.ok(cos.permission.readable);assert.equal(cos.label,'1BA-p1');
 await f.read(4999);assert.equal((await readCalls(f.calls)).filter(c=>c[1]==='read').length,4);
 await f.read(5000);assert.equal((await readCalls(f.calls)).filter(c=>c[1]==='read').length,8);
});
test('下書きと台帳外は全文対象外、対象paneの上限は8で失敗を再試行する',async t=>{
 const f=await setup(t);
 let ledger=await readFile(join(f.root,'ledger.md'),'utf8');
 await writeFile(join(f.root,'ledger.md'),ledger.replace('| 外部待ち |','| 下書き |'));
 let sources=await f.read();assert.equal(sources.permissionScreens?.['w1AV:p1'],undefined);
 let board=buildBoard(sources,new Date(0));assert.equal(board.turns.find(t=>t.paneId==='w1AV:p1').permission,null);
 const unlisted={...f.agents[0],pane_id:'wFREE:p1',workspace_id:'wFREE'};
 f.agents.push(unlisted);f.env.FAKE_HERDR_AGENTS=JSON.stringify({result:{agents:f.agents}});
 sources=await f.read(5000);assert.equal(sources.permissionScreens['wFREE:p1'],undefined);
 await writeFile(join(f.root,'ledger.md'),ledger);
 f.agents.splice(0,f.agents.length,...Array.from({length:10},(_,i)=>({...f.agents[0],pane_id:`w1BB:p${i+1}`})));
 f.env.FAKE_HERDR_AGENTS=JSON.stringify({result:{agents:f.agents}});
 sources=await f.read(10000);assert.equal(Object.values(sources.permissionScreens).filter(s=>s.ok).length,8);
 assert.equal(sources.permissionScreens['w1BB:p9'].reason,'画面の読み取り上限を超えました');
 f.env.FAKE_HERDR_READ_FAIL='1';sources=await f.read(15000);assert.equal(sources.permissionScreens['w1BB:p1'].ok,false);
 delete f.env.FAKE_HERDR_READ_FAIL;sources=await f.read(15001);assert.equal(sources.permissionScreens['w1BB:p1'].ok,true);
});
test('壊れた画面は切らずに返し、契約がunionと上限を検査する',async t=>{
 const f=await setup(t);f.env.FAKE_HERDR_SCREEN='  <script>demo</script>\n\t原文  ';
 const board=buildBoard(await f.read(),new Date(0)),turn=board.turns.find(t=>t.kind==='permission');
 assert.equal(turn.permission.readable,false);assert.deepEqual(turn.permission.lines,['  <script>demo</script>','\t原文  ','']);
 for(const permission of [{readable:false,reason:'x',lines:Array(201).fill('')},{readable:false,reason:'x',lines:['x'.repeat(2001)]},{readable:false,lines:[]},{readable:true,tool:'Bash command'},{readable:'yes'},undefined]){
  const bad=structuredClone(board);bad.turns.find(t=>t.key===turn.key).permission=permission;assert.ok(validateBoard(bad).length,JSON.stringify(permission));
 }
});
test('読み取れない理由と200行・2000字の上限を表示用に保つ',async()=>{
 const {permissionView}=await import('../src/judge/permission-view.js');
 assert.deepEqual(permissionView({ok:false,reason:'失敗'}),{readable:false,reason:'失敗',lines:[]});
 const p=permissionView({ok:true,stdout:Array(205).fill('あ'.repeat(2001)).join('\n')});
 assert.equal(p.readable,false);assert.equal(p.lines.length,200);assert.equal([...p.lines[0]].length,2000);
});
test('キー送信と許可入口を指定した層に限定しsendKeyは番号以外を拒否する',async()=>{
 async function files(dir){const es=await readdir(dir,{withFileTypes:true});return (await Promise.all(es.map(e=>e.isDirectory()?files(join(dir,e.name)):join(dir,e.name)))).flat();}
 for(const file of [...await files('src'),...await files('bin')]){const text=await readFile(file,'utf8');if(text.includes('send-keys'))assert.equal(file,'src/io/herdr-cli.js');if(text.includes('/api/permission'))assert.ok(['src/server/app.js','src/server/permission-send.js'].includes(file),file);}
 const herdr=createHerdr({path:fakeHerdr});for(const key of ['0','10','Enter','Escape','1\n',1,null])assert.throws(()=>herdr.sendKey('wD1:p1',key));
});
test('CoSでなくなった台帳外のpaneにはpermissionを付けない',async t=>{
 const f=await setup(t),sources=await f.read();sources.cosState={kind:'text',text:'pane=wOTHER:p1\n'};
 const board=buildBoard(sources,new Date(0));
 assert.equal(board.turns.find(t=>t.paneId==='w1BA:p1').permission,null);
});
test('Claude以外の画面は原文付きの読めない確認になる',async()=>{
 const {permissionView}=await import('../src/judge/permission-view.js');
 const p=permissionView({ok:true,stdout:permissionScreen()},'other');assert.equal(p.readable,false);assert.ok(p.lines.length);assert.match(p.reason,/Claude/);
});
test('カード側のpermissionとseqも契約で検査する',async t=>{
 const f=await setup(t),board=buildBoard(await f.read(),new Date(0));
 for(const change of [pane=>pane.permission={readable:'bad'},pane=>pane.permissionSeq=-1]){
  const bad=structuredClone(board),pane=bad.columns.flatMap(c=>c.cards).flatMap(c=>c.panes).find(p=>p.status==='blocked');change(pane);assert.ok(validateBoard(bad).length);
 }
});
