import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionsView} from '../public/session-view.js';

const at = minutes => new Date(Date.UTC(2026,0,2,0,-minutes)).toISOString();
const pane = (status,repo='') => ({status,repo,paneId:'w1:p1',title:'端末',agent:'claude',role:'other'});
const task = (id,patch={}) => ({kind:'task',id,title:id,workspace:null,updatedAt:null,
  panes:[pane('idle')],prs:[],reason:'判定',...patch});
const session = (id,number,blocked=false) => ({kind:'session',workspace:{id,number,label:id},
  blocked,isCos:false,panes:[pane(blocked?'blocked':'idle')]});
const board = (columns,patch={}) => ({generatedAt:at(0),ledger:{ok:true},herdr:{ok:true},
  turns:[],prStages:[],alerts:[],drafts:[task('draft')],
  columns:Object.entries(columns).map(([key,cards])=>({key,cards,available:true})),...patch});
const one = (patch,extra) => sessionsView(board({working:[task('A',patch)]},extra)).rows[0];

test('手動確認用データはサーバーの契約を満たし、行と台帳外の番が出る',async()=>{
  const {fixtureBoard}=await import('./sessions-layout-fixture.js');
  const {validateBoard}=await import('../src/contract.js');
  const b=fixtureBoard();
  assert.equal(b.settings?.via,'local');
  assert.equal(b.canWrite,false);
  assert.deepEqual(validateBoard(b),[]);
  const {rows,sessions}=sessionsView(b);
  assert.ok(sessions.some(c=>c.motion==='your-turn'&&c.stops[0].text.includes('直接答えます')));
  assert.ok(rows.some(c=>c.now?.text.length>120&&c.prs.unmerged.length));
  assert.ok(rows.some(c=>c.chip.check));
  assert.ok(rows.some(c=>c.motion==='running'));
  assert.ok(rows.some(c=>c.motion==='quiet'));
  assert.ok(rows.some(c=>c.motion==='resident'));
});

test('札・集計・対象外と入力の保持',()=>{
  const b=board({done:[task('done')],unlisted:[session('w',3)],lost:[task('L')],
    external:[task('E')],'your-turn':[task('Y')],working:[task('Q'),task('U',{panes:[]}),task('R',{panes:[pane('working')]})]});
  const original=structuredClone(b);
  const v=sessionsView(b);
  assert.deepEqual(b,original);
  assert.equal(v.summary,'進行中 6 件 · あなたの番 1 · Claude の番 3（動いている 1）· 外部待ち 1 · 迷子 1 · 台帳に無いセッション 1');
  assert.deepEqual([...v.rows,...v.sessions].map(c=>[c.id,c.chip.tone,c.chip.label]),[
    ['E','external','外部待ち'],['L','lost','迷子'],['Q','claude-quiet','Claude の番 · 停止'],
    ['R','claude','Claude 作業中'],['U','unknown','Claude の番（動きは不明）'],['Y','you','あなた'],['w','none','台帳に無い']]);
  assert.equal(v.rows.at(-1).stops[0].text,'あなたの返事を待っています');
});

test('Herdr が不完全なら停止を断定せず、観測できた動きは優先',()=>{
  for(const statuses of [[],['unknown'],['blocked','idle']]){
    assert.equal(one({panes:statuses.map(s=>pane(s))}).motion,'working-unknown');
  }
  const partial={herdr:{ok:true,agentsPartial:true}};
  assert.equal(one({},partial).motion,'working-unknown');
  assert.equal(one({panes:[pane('unknown'),pane('working')]},partial).motion,'running');
  const quiet=one({panes:[pane('done'),pane('idle')]});
  assert.equal(quiet.motion,'quiet');
  assert.match(quiet.stops[0].text,/全部止まっています/);
  const v=sessionsView(board({working:[task('A')]},{herdr:{ok:false}}));
  assert.match(v.summary,/Claude の番 1（動きは不明）/);
  assert.equal(v.rows[0].panes,null);
  assert.equal(v.rows[0].stops[0].text,'pane の動きを確かめられません');
});

test('台帳エラー時はサーバーの案内も出さない',()=>{
  assert.deepEqual(sessionsView(board({unlisted:[session('w',1)]},{ledger:{ok:false,reason:'欠損'},alerts:[{message:'一覧'}]})),
    {state:'ledger-error',message:'台帳を読めません（欠損）',summary:'',rows:[],sessions:[],alerts:[]});
});

test('台帳外の番は workspace ごとに分けて直接回答を案内',()=>{
  const cards=[session('w1',1,true),{...session('w2',2,true),isCos:true}];
  const turns=cards.map(({workspace})=>({taskId:null,workspace,summary:'確認'+workspace.id,direct:true}));
  const v=sessionsView(board({'your-turn':cards},{turns,checks:[{id:'w1',message:'別件'}]}));
  assert.equal(v.summary,'進行中 0 件 · あなたの番 0 · Claude の番 0（動いている 0）· 外部待ち 0 · 台帳に無いセッション 2');
  const [a,b]=v.sessions;
  assert.equal(a.chip.check,false);
  assert.equal(b.title,'CoS');
  assert.deepEqual([a.anchor,b.anchor],['s-session-w1','s-session-w2']);
  for(const c of [a,b]){
    assert.deepEqual(c.stops,[{tone:'plain',link:false,text:'あなたの番 1 件: 確認'+c.id+'。この pane で直接答えます'}]);
    assert.equal(c.now,null);
    assert.deepEqual(c.prs,{unmerged:[],merged:0,pips:[],total:0});
  }
  const mixed=sessionsView(board({working:[task('ws-w1')],unlisted:[session('w1',1)]}));
  assert.deepEqual([...mixed.sessions,...mixed.rows].map(c=>c.anchor),['s-session-w1','s-task-ws-w1']);
});

test('台帳外の直接回答は最古の番の札、札がなければ pane ID を示す',()=>{
  const card=session('w1',1,true);
  card.panes.push({...pane('blocked'),paneId:'w1:p2'});
  const turns=[
    {taskId:null,workspace:card.workspace,since:at(1),summary:'新',label:'beta-p2',paneId:'w1:p2'},
    {taskId:null,workspace:card.workspace,since:at(5),summary:'古',label:'alpha-p1',paneId:'w1:p1'},
  ];
  const line=()=>sessionsView(board({'your-turn':[card]},{turns})).sessions[0].stops[0].text;
  assert.equal(line(),'あなたの番 2 件: 【alpha-p1】古。この pane で直接答えます');
  turns[1].label=null;
  assert.equal(line(),'あなたの番 2 件: 【w1:p1】古。この pane で直接答えます');
});

test('要確認の文を重複なく表示しカード単位で集計',()=>{
  const checks=['ledger','herdr','inbox','-','C','C'].map(id=>({id,message:id}));
  const v=sessionsView(board({working:[task('A',{needsCheck:'警告'}),task('B',{askError:'問い'}),
    task('C'),task('D')]},{checks}));
  assert.deepEqual(v.rows.flatMap(c=>c.stops.filter(s=>s.tone==='warn').map(s=>s.text)),['警告','問い','C']);
  assert.deepEqual(v.rows.map(c=>c.chip.check),[true,true,true,false]);
  assert.equal(one({needsCheck:'同じ',askError:'同じ'}).stops.length,2);
});

test('場所は 0 も含め番号順、閉、不明の順',()=>{
  const workspace={id:'wA1',present:false,number:null};
  const placed=n=>task('T'+n,{workspace:{id:'w'+n,number:n}});
  const v=sessionsView(board({unlisted:[session('a',null),session('b',10),session('c',2),session('d',0)],
    lost:[task('X',{workspace})],working:[placed(10),task('Z')],external:[placed(0)],'your-turn':[placed(2)]}));
  assert.deepEqual(v.rows.map(c=>c.place),['0','2','10','閉','?']);
  assert.deepEqual(v.sessions.map(c=>c.id),['d','c','b','a']);
  assert.equal(one({workspace}).place,'閉');
  assert.equal(one({workspace},{herdr:{ok:true,workspacesPartial:true}}).place,'?');
  assert.equal(one({workspace},{herdr:{ok:false}}).place,'?');
});

test('workspace が未記録・未作成・無効なら閉と表示しない',()=>{
  const workspaces=[null,{id:'（未作成）',present:false,number:null},{id:'w-1',present:true,number:1}];
  assert.deepEqual(workspaces.map(workspace=>one({workspace}).place),['?','?','?']);
});

test('経過の境界と未来・不明',()=>{
  for(const [m,want] of [[0,'0 分前'],[59,'59 分前'],[60,'1 時間前'],[63,'1 時間 3 分前'],[1440,'1 日前'],[2950,'2 日前'],[-1,'0 分前']]){
    assert.equal(one({updatedAt:at(m)}).time,'更新 '+want);
  }
  for(const updatedAt of [null,'invalid'])assert.equal(one({updatedAt}).time,'');
});

test('題と報告は空値を補い、同時刻は seq が大きい方を日本時間で表示',()=>{
  const latestReport={at:at(1),seq:2,text:' 報告\n  全文 '};
  const latestNote={at:at(0),seq:1,text:'メモ'};
  assert.deepEqual(one({latestReport,latestNote}).now,{label:'メモ 09:00',text:'メモ'});
  assert.deepEqual(one({latestReport,latestNote:{...latestNote,at:at(1)}}).now,{label:'報告 08:59',text:'報告 全文'});
  assert.deepEqual(one({latestReport,latestNote:{...latestNote,at:at(1),seq:3}}).now,{label:'メモ 08:59',text:'メモ'});
  assert.deepEqual(one({nextAction:'次'}).now,{label:'次の一手',text:'次'});
  assert.equal(one({title:''}).title,'A');
  assert.equal(one({}).now,null);
  assert.equal(one({type:'開発',area:'例'}).meta,'A · 開発 · 例');
});

test('番は締切順に依存せず最古の要約を採用、時刻なしなら先頭で待ち時間なし',()=>{
  const turns=[['A',1,'急ぎ'],['B',null,'先頭'],['B',null,'次'],['A',20,'古い']].map(([taskId,m,summary])=>
    ({taskId,since:m===null?null:at(m),summary,title:'題'}));
  const v=sessionsView(board({'your-turn':[task('C'),task('B',{updatedAt:at(10)}),task('A')]},{turns}));
  const cards=v.rows;
  assert.deepEqual(cards.map(c=>c.id),['A','B','C']);
  assert.deepEqual(cards.map(c=>c.time),['待ち 20 分','','']);
  assert.equal(cards[0].chip.label,'あなた 2 件');
  assert.deepEqual(cards[0].stops[0],{text:'あなたの番 2 件: 古い',link:true,tone:'plain'});
  assert.equal(cards[1].stops[0].text,'あなたの番 2 件: 先頭');
});

test('pane の点と主担当、名前の代替、接頭辞と衝突',()=>{
  const panes=[{...pane('working','example-app-backend'),role:'lead'},pane('blocked','example-app-frontend'),
    pane('idle','other-tools'),{...pane('done'),name:'補助',agent:'codex'},pane('unknown')];
  const dots=one({panes}).panes;
  assert.deepEqual(dots.map(p=>p.dot),['working','blocked','stopped','stopped','unknown']);
  assert.deepEqual(dots.map(p=>p.label),['backend(主)','frontend','other-tools','補助 codex','w1:p1']);
  panes[2].repo='example-tools';
  assert.equal(one({panes}).panes[2].label,'tools');
  const names=['a-api','a-web','b-api','b-ios'];
  assert.deepEqual(one({panes:names.map(n=>pane('idle',n))}).panes.map(p=>p.label),['a-api','web','b-api','ios']);
});

test('PR は前回値・閉じたもの・未取得を残し、最新のマージ可能だけ橙',()=>{
  const prs=Array.from({length:7},(_,i)=>({label:'demo-web#'+(i+1),url:'https://github.com/example/demo-web/pull/'+(i+1)}));
  prs[6].url='https://github.com.invalid/';
  const prStages=['mergeable','mergeable','merged','closed','unknown'].map((stage,i)=>({
    stage,url:prs[i].url,checkedAt:at(0),github:i===4?null:{},read:['ok','stale','stale','ok','error'][i],readReason:'失敗'}));
  const v=sessionsView(board({working:[task('A',{prs,panes:[pane('idle','demo-api')]}),task('B',{prs:[prs[0]]})]},{prStages}));
  const {merged,unmerged}=v.rows[0].prs;
  assert.equal(merged,1);
  assert.equal(unmerged[0].label,'web#1');
  assert.deepEqual(unmerged.map(p=>p.stage),['マージできる','前回（09:00）: マージできる','閉じた（マージなし）','GitHub を読めません（失敗）','','']);
  assert.equal(unmerged.at(-1).url,null);
  assert.equal(v.rows[0].prs.total,7);
  assert.deepEqual(v.rows[0].prs.pips,['mergeable','open','merged','closed','open','open','open']);
});

test('見た目の確認用に濃い帯、窓外、未報告、短い待ちと長い待ちがある',async()=>{
  const {fixtureTimeline}=await import('./sessions-layout-fixture.js');
  const {tasks}=fixtureTimeline();
  assert.ok(tasks.some(task=>task.marks.length>40));
  assert.ok(tasks.some(task=>task.reports==='ok'&&!task.marks.length));
  assert.ok(tasks.some(task=>task.reports==='none'));
  const waits=tasks.flatMap(task=>task.segments).filter(s=>s.state==='you');
  assert.ok(waits.some(s=>Date.parse(s.to)-Date.parse(s.from)===1000));
  assert.ok(waits.some(s=>Date.parse(s.to)-Date.parse(s.from)>3600000));
});

test('常駐の札と件数を外部待ちから分け、0件なら省く',()=>{
  const v=sessionsView(board({external:[task('E')],resident:[task('A')]}));
  assert.match(v.summary,/外部待ち 1 · 常駐 1/);
  const row=v.rows.find(r=>r.id==='A');
  assert.deepEqual([row.motion,row.chip.tone,row.chip.label],['resident','resident','常駐 · 見張り中']);
  assert.doesNotMatch(sessionsView(board({external:[task('E')]})).summary,/常駐/);
});

test('5bは場所を閉、札を常駐 · 眠り中とする',()=>{
  const [row]=sessionsView(board({resident:[task('S',{rule:'5b'})]})).rows;
  assert.deepEqual([row.place,row.chip.label],['閉','常駐 · 眠り中']);
});
