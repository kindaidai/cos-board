import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../src/judge/turns.js').catch(()=>({}));
const now=new Date('2026-11-27T10:00:00Z');
const task=()=>({kind:'task',id:'T1',title:'タスク',nextAction:'',ledgerState:'作業中',ledgerUpdatedRaw:'11-27 18:00',workspace:{id:'w1',number:2,present:true},canFocus:true,asks:[],panes:[],latestReport:null});
const ask={file:'1.md',number:1,answered:false,title:'選択',question:'どちら？',options:[],since:'2026-11-27T07:00:00.000Z'};
const pane={paneId:'w1:p1',status:'blocked',prompt:{ok:true,question:'実行？',options:[]},blockedSince:'2026-11-27T08:00:00.000Z'};
test('4種別、報告優先の時刻、古い順、固有キー',()=>{
  assert.equal(typeof mod.buildTurns,'function');
  const a={...task(),asks:[ask],panes:[pane],nextAction:'ユーザー: PRをマージ',latestReport:{state:'need-user',text:'確認',at:'2026-11-27T08:30:00.000Z'}};
  const b={...task(),id:'T2',nextAction:'あなた：場所を閉じる'};
  const rows=mod.buildTurns([a,b],now);
  assert.deepEqual(rows.map(r=>r.kind),['ask','permission','manual','merge','manual']);
  assert.deepEqual(rows.map(r=>r.category),['decision','permission','work','merge','work']);
  assert.equal(rows[2].sinceSource,'report'); assert.equal(rows[3].sinceSource,'ledger');
  assert.equal(new Set(rows.map(r=>r.key)).size,5);
});
test('タスクと CoS の全文を判定だけに使い、期限順と作業の種別を保つ',()=>{
  const merge={...ask,title:'[マージ] PR',form:'work'};
  const send={...ask,file:'2.md',number:2,title:'案',body:'# ask/2 案を送るか\n送り先: #general',since:null,deadline:'2026-11-28T00:00:00Z'};
  const rows=mod.buildTurns([{...task(),asks:[merge,send]}],now,{cosAsks:{asks:[{...send,deadline:null}]}});
  assert.deepEqual(rows.map(r=>[r.taskId,r.kind,r.form,r.category,r.summary]),[
    ['T1','ask','question','slack','案'],['T1','ask','work','merge','[マージ] PR'],['cos','ask','question','slack','案'],
  ]);
  assert.ok(rows.every(r=>!('body' in r)));
});
test('問いを参照する台帳・報告は回答済みか一覧にある問いが全てあれば抑止する',()=>{
  assert.equal(typeof mod.buildTurns,'function');
  for (const answered of [true,false]) {
    const a={...task(),asks:[{...ask,answered}],nextAction:'ユーザー: ask/1.md へ回答',ledgerState:'あなた待ち',latestReport:{state:'need-user',text:'ask/1 を確認',at:'2026-11-27T08:00:00.000Z'}};
    const rows=mod.buildTurns([a],now);
    assert.equal(rows.length,answered ? 0 : 1);
    if(!answered)assert.equal(rows[0].askFile,ask.file);
  }
  const missing={...task(),nextAction:'ユーザー: ask/2 を確認'};
  assert.equal(mod.buildTurns([missing],now)[0].kind,'ask');
  const mixed={...task(),asks:[ask],nextAction:'ユーザー: ask/1・ask/2 を確認'};
  assert.equal(mod.buildTurns([mixed],now).length,2);
});
test('台帳だけの待ち、報告のみ、note除外後の報告と時刻無しの順',()=>{
  assert.equal(typeof mod.buildTurns,'function');
  const a={...task(),ledgerState:'あなた待ち',ledgerUpdatedRaw:''};
  const b={...task(),id:'T2',latestReport:{state:'need-user',text:'手作業',at:'2026-11-27T08:00:00.000Z'}};
  assert.deepEqual(mod.buildTurns([a,b],now).map(r=>r.taskId),['T2','T1']);
  assert.equal(mod.buildTurns([{...a,panes:[pane]}],now).length,1);
});
test('台帳に無いセッションとCoSの確認は直接回答を案内し重複paneを除く',()=>{
  assert.equal(typeof mod.buildTurns,'function');
  const s={kind:'session',workspace:{id:'w1',number:2,label:'独立'},isCos:true,panes:[pane,pane]};
  const rows=mod.buildTurns([s],now);
  assert.equal(rows.length,1); assert.equal(rows[0].direct,true);
  assert.equal(rows[0].title,'独立'); assert.match(rows[0].summary,/CoS が聞いています/);
});

test('一覧は問いと選択肢を元データから渡し、それ以外や読めない画面は空にする',()=>{
  const a={...task(),asks:[{...ask,options:['A. 進める（推奨）','B. 待つ']}],panes:[{...pane,prompt:{...pane.prompt,options:['1. Yes','2. No']}}],nextAction:'ユーザー: PRをマージ'};
  const rows=mod.buildTurns([a,{...task(),id:'T2',nextAction:'ユーザー: ask/9 に回答'},{...task(),id:'T3',nextAction:'ユーザー: 手作業'}],now);
  assert.deepEqual(rows.map(({question,options})=>({question,options})),[
    {question:'どちら？',options:['A. 進める（推奨）','B. 待つ']},
    {question:'',options:['1. Yes','2. No']},
    {question:'',options:[]},{question:'',options:[]},{question:'',options:[]}
  ]);
  for (const prompt of [null,{ok:false,reason:'読めない'}]) {
    const [row]=mod.buildTurns([{...task(),panes:[{...pane,prompt}]}],now);
    assert.equal(row.question,''); assert.deepEqual(row.options,[]);
  }
});

test('古いneed-user報告から行を作らず、同じ依頼か現在不明なら従来どおり',()=>{
  const a={...task(),currentRequest:2,latestReport:{request:1,state:'need-user',text:'確認してください',at:'2026-11-27T08:00:00.000Z'}};
  assert.equal(mod.buildTurns([a],now).length,0);
  for (const currentRequest of [1,null]) assert.equal(mod.buildTurns([{...a,currentRequest}],now).length,1);
});
for (const workspace of [task().workspace,null]) {
  test(`workspace${workspace ? 'あり' : 'なし'}でも問いの札はタスクIDと連番`,()=>{
    const card={...task(),workspace,asks:[ask],nextAction:'あなた: 手作業'};
    const rows=mod.buildTurns([card],now);
    assert.equal(rows.find(r=>r.askFile).label,'T1-1');
    assert.equal(rows.find(r=>r.kind==='manual').label,null);
  });
}

test('許可の札は隣の担当の名前を使い、名前なしならタスクIDを使う',()=>{
  const card={...task(),panes:[{...pane,name:''},{...pane,paneId:'w1:p2',name:'T1-fe'}]};
  const rows=mod.buildTurns([card],now);
  assert.equal(rows.find(r=>r.paneId==='w1:p2').label,'T1-fe-p2');
  assert.equal(rows.find(r=>r.paneId==='w1:p1').label,'T1-p1');
});

test('名前のないpaneの許可はCoSならcos、独立セッションなら札なし',()=>{
  const session={kind:'session',workspace:{id:'w1',number:2,label:'独立'},panes:[pane]};
  assert.equal(mod.buildTurns([session],now)[0].label,null);
  assert.equal(mod.buildTurns([{...session,isCos:true}],now,{cos:{paneId:'w1:p1'}})[0].label,'cos-p1');
});
test('CoSと同じworkspaceの名前のないほかのpaneにはcosを付けない',()=>{
  const session={kind:'session',workspace:{id:'w1',number:2,label:'CoS'},isCos:true,panes:[pane,{...pane,paneId:'w1:p2'}]};
  const rows=mod.buildTurns([session],now,{cos:{paneId:'w1:p1'}});
  assert.equal(rows.find(r=>r.paneId==='w1:p1').label,'cos-p1');
  assert.equal(rows.find(r=>r.paneId==='w1:p2').label,null);
});
test('pane番号を読めない許可には札を付けない',()=>{
  const card={...task(),panes:[{...pane,paneId:'bad',name:'review'}]};
  assert.equal(mod.buildTurns([card],now)[0].label,null);
});

test('古く一覧にない問いへの参照は残し、答え済みへの参照は抑止する',()=>{
  for (const source of ['ledger','report']) {
    for (const old of [{...ask,stale:true},{...ask,answered:true}]) {
      const a={...task(),asks:[old,{...ask,number:2,file:'2.md'}]};
      const text='ask/1 と ask/2 を確認';
      if(source==='ledger') a.nextAction='あなた: '+text;
      else a.latestReport={state:'need-user',text,at:'2026-11-27T08:00:00.000Z'};
      const rows=mod.buildTurns([a],now);
      assert.equal(rows.length,old.answered ? 1 : 2);
      assert.equal(rows.some(r=>r.askFile===null && r.summary===text),!old.answered);
    }
  }
});

for(const state of ['answered','acked','applied','legacy-answered'])test(`${state}のask/1.mdを指すneed-userを出し直さない`,()=>{
 const card={...task(),asks:[{...ask,answered:true,state,stale:true}],latestReport:{state:'need-user',text:'ask/1.md: 配色',at:'2026-11-27T08:00:00.000Z'}};
 assert.deepEqual(mod.buildTurns([card],now),[]);
});
test('文中の区切り直後にあるあなた宛ての用件を独立した台帳行にする',()=>{
 for(const separator of ['',' ','。','、','/','／','→',';','；']){const c={...task(),id:'DEMO-101',nextAction:(separator?'監視'+separator:'')+'あなた：確認する',latestReport:{state:'need-user',text:'別の確認',at:'2026-11-27T08:00:00.000Z'}};const rows=mod.buildTurns([c],now);assert.equal(rows.length,2);assert.equal(rows.find(r=>r.key==='task:DEMO-101').summary,'確認する');assert.equal(rows.find(r=>r.key==='task:DEMO-101').sinceSource,'ledger');assert.equal(rows.find(r=>r.key==='report:DEMO-101').sinceSource,'report');}
 assert.equal(mod.buildTurns([{...task(),nextAction:'これはあなた: 確認'}],now).length,0);
 const c={...task(),id:'DEMO-101',nextAction:'あなた: 確認',latestReport:{state:'need-user',text:'確認',at:'2026-11-27T08:00:00.000Z'}};assert.deepEqual(mod.buildTurns([c],now).map(r=>r.key),['task:DEMO-101']);
});

test('fix1-2: reports on draft/done tasks are not live user work',()=>{
 for(const ledgerState of ['下書き','完了'])assert.deepEqual(mod.buildTurns([{...task(),ledgerState,latestReport:{request:1,state:'need-user',text:'確認',at:'2026-11-27T08:00:00Z'}}],now),[]);
});

test('fix1-6: explicit no-work actions do not create turns or suppress real reports',()=>{
 for(const marker of ['あなた:','ユーザー:','あなた：'])for(const text of ['なし','不要','-',' なし。 ','。不要。','　-。　']){
  const card={...task(),ledgerState:'あなた待ち',nextAction:marker+text};assert.deepEqual(mod.buildTurns([card],now),[],card.nextAction);
  const rows=mod.buildTurns([{...card,latestReport:{request:1,state:'need-user',text:'別の確認',at:'2026-11-27T08:00:00Z'}}],now);assert.equal(rows.length,1);assert.equal(rows[0].key,'report:T1');
 }
 for(const text of ['不要なものを消す','なしでは進めない','- を入力する'])assert.equal(mod.buildTurns([{...task(),nextAction:'あなた: '+text}],now).length,1);
});

test('件は問い、CoS の対象、札の title の順で選び、元の title を保つ',()=>{
  const target={...ask,body:'- 対象: T1'};
  const named={...target,file:'2.md',number:2,subject:'配布の件'};
  const card={...task(),asks:[ask,named],panes:[pane],nextAction:'あなた: 確認'};
  const rows=mod.buildTurns([card],now,{cosAsks:{asks:[target,named,{...ask,file:'3.md',number:3}]}});
  assert.deepEqual(Object.fromEntries(rows.map(r=>[r.key,r.subject])),{
    'ask:T1:1.md':'タスク','ask:T1:2.md':'配布の件','pane:w1:p1':'タスク','task:T1':'タスク',
    'ask:cos:1.md':'タスク','ask:cos:2.md':'配布の件','ask:cos:3.md':'CoS の確認',
  });
  for(const r of rows)assert.equal(r.title,r.taskId==='cos'?'CoS の確認':'タスク');
});
