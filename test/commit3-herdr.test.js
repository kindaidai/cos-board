import test from 'node:test';import assert from 'node:assert/strict';
import {parseHerdr} from '../src/parse/herdr.js';import {buildBoard} from '../src/judge/build-board.js';import {validateBoard} from '../src/contract.js';import {items} from '../src/watch/items.js';
const now=new Date('2026-12-01T01:00:00Z');const text=text=>({kind:'text',text});
const agent=(extra={})=>({name:'DEMO-101',workspace_id:'wD1',pane_id:'wD1:p1',agent:'claude',agent_status:'idle',...extra});
const workspace=(extra={})=>({workspace_id:'wD1',number:1,label:'デモ',...extra});
const extras=()=>({watch:{ok:true,pid:null},events:{ok:true,used:false,batches:[],seen:new Map()},lastCheck:{ok:true,at:null},slackWatch:{ok:true,enabled:false},archive:{ok:true,ids:[]}});
function source({agents=[agent()],workspaces=[workspace()],summary='作業する',report='done'}={}){return {ledger:text('## 進行中\n| ID | 状態 | workspace |\n| --- | --- | --- |\n| DEMO-101 | 作業中 | wD1 |\n'),cosState:{kind:'missing'},workspaces:{ok:true,stdout:JSON.stringify({result:{workspaces}})},agents:{ok:true,stdout:JSON.stringify({result:{agents}})},tasks:{'DEMO-101':{state:text(`- workspace: wD1\n- 主担当: 名前 DEMO-101 / pane wD1:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 1 | ${summary} | 送信済み |\n`),lead:text('session'),report:text(`1\t2026-12-01T00:00:00Z\t1\t${report}\twD1:p1\t秘密\n`)}}};}
const card=b=>b.columns.flatMap(c=>c.cards).find(c=>c.kind==='task');
const checked=s=>buildBoard(s,now,{check:{extras:extras()}});
for(const agents of [[],[agent({name:'peer',pane_id:'wD1:p2',agent_status:'working'})]]){
 test(`lead-missing: 主担当不在をすぐに検査と帯に出す（隣の担当${agents.length}人）`,()=>{
  const s=source({agents});
  s.tasks['DEMO-101'].report.text='1\t2026-12-01T01:00:00Z\t1\tworking\twD1:p1\t作業中\n';
  const b=checked(s);
  const message='主担当が Herdr に居ません（workspace は残っています）。立て直すかを確かめてください';
  assert.deepEqual(b.checks.filter(r=>r.kind==='lead-missing'),[{kind:'lead-missing',id:'DEMO-101',message}]);
  assert.ok(b.alerts.some(a=>a.message==='見落としの検査: DEMO-101 '+message));
  assert.deepEqual(validateBoard(b),[]);
 });
}
test('lead-missing: 主担当の不在が確定しない場合と対象外のタスクには出さない',()=>{
 const cases=[
  ['主担当あり',{agents:[agent()]},'10g'],
  ['Herdr失敗',{},'0',s=>{s.agents={ok:false,reason:'失敗'};}],
  ['workspace部分失敗',{workspaces:[workspace(),{}]},'6'],
  ['agent部分失敗',{agents:[{}]},'7'],
  ['leadが読めず台帳は迷子',{},'6',(s,t)=>{s.ledger.text=s.ledger.text.replace('作業中','迷子');t.lead={kind:'missing'};}],
  ['下書き',{},'1',s=>{s.ledger.text=s.ledger.text.replace('作業中','下書き');}],
  ['完了',{},'5',s=>{s.ledger.text=s.ledger.text.replace('作業中','完了');}],
  ['中止予定',{},'6',(s,t)=>{t.state.text='- 段階: 中止予定\n'+t.state.text;}],
  ['眠っている常駐',{workspaces:[]},'5b',(s,t)=>{
   s.ledger.text=s.ledger.text.replace('wD1','（閉じた）');
   t.state.text='- 常駐: はい\n'+t.state.text.replace('workspace: wD1','workspace: （閉じた）');
  }],
  ['workspaceなし',{workspaces:[]},'5a'],
  ['同じ名前の担当が2つ',{agents:[agent(),agent({pane_id:'wD1:p2'})]},'6'],
  ['別名の記録が読めない',{agents:[agent({agent_session:'copied'})]},'6',(s,t)=>{t.leadHerdr={kind:'error',reason:'失敗'};}],
  ['主担当が未起動',{},'6',(s,t)=>{t.state.text=t.state.text.replace('pane wD1:p1','pane （未起動）');}],
  ['段階がworkspace作成済み',{},'6',(s,t)=>{t.state.text='- 段階: workspace 作成済み\n'+t.state.text;}],
 ];
 for(const [name,options,rule,prepare] of cases){
  const s=source({agents:[],...options});
  prepare?.(s,s.tasks['DEMO-101']);
  const b=checked(s);
  assert.equal((card(b)??b.drafts[0]).rule,rule,name);
  assert.ok(!b.checks.some(r=>r.kind==='lead-missing'),name);
  if(rule==='5a')assert.ok(b.checks.some(r=>r.kind==='workspace-missing'));
 }
});
test('Herdrは壊れた行を警告にし、workspaceの番号とラベルだけが不正ならIDを保持する',()=>{
 let p=parseHerdr(JSON.stringify({result:{workspaces:[workspace(),workspace({workspace_id:'wD2',number:'bad',label:null}),{}]}}),'workspaces');assert.equal(p.errors.length,0);assert.equal(p.dropped,1);assert.equal(p.warnings.length,2);assert.deepEqual(p.value[1],workspace({workspace_id:'wD2',number:null,label:''}));
 p=parseHerdr(JSON.stringify({result:{agents:[agent(),{workspace_id:'wD1'},null]}}),'agents');assert.equal(p.errors.length,0);assert.equal(p.dropped,2);assert.equal(p.value.length,1);assert.equal(p.warnings.length,2);
 for(const s of ['bad','{}','{"error":{"message":"失敗"}}']){const failed=parseHerdr(s,'agents');assert.ok(failed.errors.length);assert.deepEqual(failed.warnings,[]);assert.equal(failed.dropped,0);}
});
test('agent部分失敗時は完了・停滞・迷子を推測せず、見えているblockedとworkingは使う',()=>{
 for(const [report,summary] of [['done','作業する'],['done','閉じる前の片付け'],['working','作業する']])for(const agents of [[agent(),{}],[{}]]){
  const b=buildBoard(source({agents,report,summary}),now,{check:{extras:extras()}});assert.equal(b.herdr.ok,true);assert.equal(b.herdr.agentsPartial,true);assert.equal(card(b).rule,'7');assert.equal(card(b).canClose,false);assert.notEqual(card(b).state,'迷子');assert.equal(b.checks.some(r=>['cleanup-unsent','ledger-not-done','stalled'].includes(r.kind)),false);assert.ok(b.checks.some(r=>r.kind==='unreadable'&&r.id==='herdr'));assert.ok(b.alerts.some(a=>a.level==='warn'&&a.message.startsWith('Herdr の一覧: 読めない行 1 件')));
 }
 for(const [status,rule] of [['blocked','8'],['working','9']])assert.equal(card(buildBoard(source({agents:[agent({agent_status:status}),{}]}),now)).rule,rule);
});
test('番号不明workspaceを残し、null番号のセッションは最後に並べ、契約を通す',()=>{
 const s=source({workspaces:[workspace({number:'bad'}),workspace({workspace_id:'wD2',number:null}),workspace({workspace_id:'wD3',number:3})],agents:[agent(),agent({workspace_id:'wD2',pane_id:'wD2:p1',name:'other'}),agent({workspace_id:'wD3',pane_id:'wD3:p1',name:'another'})]});
 const b=buildBoard(s,now,{check:{extras:extras()}});assert.equal(card(b).workspace.present,true);assert.equal(card(b).workspace.number,null);assert.equal(b.checks.some(r=>r.kind==='workspace-missing'),false);assert.deepEqual(b.columns.flatMap(c=>c.cards).filter(c=>c.kind==='session').map(c=>c.workspace.number),[3,null]);assert.deepEqual(validateBoard(b),[]);
});
test('workspaceを読み飛ばした一覧ではclosedとworkspace-missingを出さない',()=>{
 const s=source({workspaces:[{}]}),b=buildBoard(s,now,{check:{extras:extras()}});assert.equal(b.checks.some(r=>r.kind==='workspace-missing'),false);assert.ok(b.checks.some(r=>r.kind==='unreadable'));
 assert.equal(items({rows:[{id:'DEMO-101',workspace:'wD1'}],tasks:{},herdr:{workspaces:[],agents:[],workspacesPartial:true}},now).some(item=>item.kind==='closed'),false);
});
test('readSourcesは不完全なagent一覧でも読めたblocked paneの画面を取得する',async t=>{
 const {setup}=await import('./answer-helpers.js'),{writeFile}=await import('node:fs/promises'),{join}=await import('node:path'),{readSources}=await import('../src/io/read-sources.js'),f=await setup(t);await writeFile(join(f.root,'ledger.md'),source().ledger.text);let reads=0;
 const sources=await readSources({cosRoot:f.root,herdr:{list:async()=>({ok:true,stdout:JSON.stringify({result:{workspaces:[workspace()],agents:[agent({agent_status:'blocked'}),{}]}})}),read:async()=>{reads++;return {ok:true,stdout:'demo'};}}});assert.equal(reads,1);assert.equal(sources.permissionScreens['wD1:p1'].ok,true);assert.equal(parseHerdr(sources.agents.stdout,'agents').dropped,1);
});
