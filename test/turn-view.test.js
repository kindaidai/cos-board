import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../public/turn-view.js').catch(()=>({}));
const turn={key:'ask:T1:1.md',kind:'ask',taskId:'T1',title:'タスク',summary:'質問',question:'',options:[],workspace:{id:'w1',number:2},paneId:null,askFile:'1.md',canFocus:true,direct:false,since:'2026-11-27T00:00:00.000Z',sinceSource:'file'};
const now=Date.parse('2026-11-27T02:01:00Z');
test('一覧の文言・場所・経過・ボタンを種別から組む',()=>{
  assert.equal(typeof mod.turnView,'function');
  assert.equal(mod.turnView(turn,now).categoryLabel,'判断');
  assert.equal(mod.turnView(turn,now).location,'場所 2');
  assert.deepEqual(mod.turnView(turn,now).focusTarget,{workspaceId:'w1'});
  assert.equal(mod.turnView(turn,now).detailLabel,'全文');
  const permission=mod.turnView({...turn,kind:'permission',paneId:'w1:p1',askFile:null,direct:true,sinceSource:'observed'},now);
  assert.equal(permission.categoryLabel,'許可'); assert.equal(permission.detailLabel,'画面を読む');
  assert.match(permission.location,/この pane で直接答える/);
  assert.match(permission.waited,/121 分以上（ボードが気づいてから）/);
  assert.deepEqual(permission.focusTarget,{workspaceId:'w1',paneId:'w1:p1'});
  for (const [kind,label] of [['merge','マージ'],['manual','作業']]) {
    const v=mod.turnView({...turn,kind,askFile:null,canFocus:false},now);
    assert.equal(v.categoryLabel,label); assert.equal(v.detailLabel,null); assert.equal(v.focusTarget,null);
  }
});
test('経過時刻は不明・未来・1分未満を扱う',()=>{
  assert.equal(typeof mod.waited,'function');
  assert.equal(mod.waited(null,now),'時刻不明');
  assert.equal(mod.waited('2026-11-28T00:00:00Z',now),'1 分以内');
  assert.equal(mod.waited('2026-11-27T02:00:40Z',now),'1 分以内');
});
test('dialogは下書き・問い・paneを探して安全な本文を返す',()=>{
  assert.equal(typeof mod.detailContent,'function');
  const card={kind:'task',id:'T1',asks:[{file:'1.md',title:'問いの題',body:'<script>text</script>',error:null}],panes:[{paneId:'w1:p1',prompt:{ok:true,text:'画面全文'}}]};
  const board={drafts:[card],columns:[]};
  assert.equal(mod.detailContent(board,turn).body,'<script>text</script>');
  assert.equal(mod.detailContent(board,{...turn,kind:'permission',paneId:'w1:p1'}).body,'画面全文');
  card.panes[0].prompt={ok:false,reason:'時間切れ'};
  assert.match(mod.detailContent(board,{...turn,kind:'permission',paneId:'w1:p1'}).body,/時間切れ/);
  assert.match(mod.detailContent(board,{...turn,askFile:'2.md'}).body,/見つかりません/);
});

test('問いの表示モデルは空欄と推奨の強調を扱い、元データを保つ',()=>{
  assert.equal(typeof mod.questionView,'function');
  assert.deepEqual(mod.questionView({question:'',options:[]}),{question:'',options:[]});
  const source={question:'実行しますか？',options:['A. 進める（推奨）','B. <script>待つ</script>']};
  assert.deepEqual(mod.questionView(source),{question:source.question,options:[
    {text:source.options[0],recommended:true},{text:source.options[1],recommended:false}
  ]});
});

test('札を一覧の見出しから分ける',()=>{
  assert.equal(mod.turnView({...turn,label:'T1-2'},now).summary,'質問');
  assert.equal(mod.turnView({...turn,label:null},now).summary,'質問');
});

test('問いの詳細もworkspaceの有無によらずタスクIDと連番を札にする',()=>{
  for (const workspace of [turn.workspace,null]) {
    const target=mod.askDetailTarget({id:'T1',workspace},{file:'2.md',number:2});
    assert.equal(target.label,'T1-2');
  }
});

test('一覧だけで同じ種類の先頭の印を除き、印だけの題を保つ',()=>{
  for(const [category,summary,expected] of [
    ['email','[email の送信] 確認','確認'],['email','[Email]','[Email]'],['email','確認（Email）','確認（Email）'],
    ['slack','[Slack の送信] 確認','確認'],['merge','[マージ] PR','PR'],['merge','[マージ]','[マージ]'],
    ['decision','[Slack] 確認','[Slack] 確認'],['slack','[Jira] 確認','[Jira] 確認'],['merge','[PR] 案','[PR] 案'],
  ])assert.equal(mod.turnView({...turn,category,summary,label:'T1-1'},now).summary,expected);
  assert.equal(mod.turnView({since:turn.since},now).waited,'2 時間 1 分');
});

const initial={category:null,known:new Set()};
test('未知・旧形式の札もラベルと件数と絞り込みが一致する',()=>{
  const rows=[{kind:'permission'},{kind:'merge',category:'future'},{kind:'ask',category:'slack'},{kind:'ask',category:'email'},turn,{kind:'manual'},{kind:'ask',form:'work',category:'unknown'}];
  const view=mod.turnFilterView(rows,initial);
  assert.deepEqual(view.buttons.map(b=>[b.label,b.count]),[['すべて',7],['許可',1],['マージ',1],['Slack 返信',1],['Email',1],['判断',1],['作業',2]]);
  for(const button of view.buttons.slice(1)){
    const selected=mod.turnFilterView(rows,mod.turnFilterPress(rows,initial,button.category));
    assert.equal(selected.visible.length,button.count);
    for(const row of selected.visible)assert.equal(mod.turnView(row,now).categoryLabel,button.label);
  }
});

test('同じ pane の次の確認と再公開した ask は隠れている間だけ新着を保つ',()=>{
  const pane={key:'pane:w:p1',kind:'permission',permissionSeq:1},ask={...turn,openId:'old'};
  const selected=mod.turnFilterPress([pane,ask],initial,'work');
  const rows=[{...pane,permissionSeq:2},{...ask,openId:'next'}];
  const view=mod.turnFilterView(rows,selected);
  assert.deepEqual(view.visible,[]);
  assert.deepEqual([view.category,view.hidden,view.hiddenFresh],['work',2,2]);
  assert.deepEqual(view.buttons.filter(b=>b.fresh).map(b=>b.category),['permission','decision']);
  assert.equal(mod.turnFilterView(rows,view).hiddenFresh,2);
  const changed=mod.turnFilterPress(rows,view,'permission');
  assert.equal(mod.turnFilterView(rows,changed).hiddenFresh,0);
  for(const category of ['permission',null])assert.deepEqual(mod.turnFilterPress(rows,changed,category),initial);
  assert.equal(mod.turnFilterView([],changed).category,null);
});

test('見えた札は既知になり消えた札は再登場で新着になる',()=>{
  const work={key:'work',kind:'manual'};
  const filter=mod.turnFilterPress([turn],initial,'work');
  const drawn=mod.turnFilterView([work],filter);
  const again=mod.turnFilterView([{...work,category:'decision'},turn],drawn);
  assert.equal(again.hiddenFresh,1);
  assert.equal(filter.known.size,1);
});

test('件が無い古い問いの詳細はタスクの題を件にする',()=>{
  const card={id:'T1',title:'タスクの題',workspace:null};
  assert.equal(mod.askDetailTarget(card,{file:'2.md',number:2,subject:null}).subject,'タスクの題');
  assert.equal(mod.askDetailTarget(card,{file:'2.md',number:2,subject:'件'}).subject,'件');
});
test('許可の確認の詳細は、件も副題もいまのボードから取る',()=>{
  const old={key:'pane:p',kind:'permission',paneId:'p',title:'旧題',subject:'旧件'};
  const board={drafts:[],turns:[{...old,title:'新題',subject:'新件'}],columns:[{cards:[{panes:[{paneId:'p',prompt:{ok:true,text:'新しい確認'}}]}]}]};
  assert.deepEqual(mod.detailContent(board,old),{subject:'新件',title:'許可の確認',subtitle:'新題 · p',body:'新しい確認'});
  assert.equal(mod.detailContent({...board,turns:[]},old).subject,'旧件');
});
