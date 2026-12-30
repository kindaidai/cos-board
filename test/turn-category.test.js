import test from 'node:test';
import assert from 'node:assert/strict';
import {turnCategory} from '../src/judge/turn-category.js';

test('許可・マージ・Slack の印は作業より優先する',()=>{
  assert.equal(turnCategory({kind:'permission',title:'[マージ] 確認'}),'permission');
  assert.equal(turnCategory({kind:'merge',title:'[Slack] 確認'}),'merge');
  assert.equal(turnCategory({kind:'ask',title:'[マージ] 確認（Slack）'}),'merge');
  for(const title of ['[Slack の送信] 確認','確認（Slack）','確認（[Slack]）'])
    assert.equal(turnCategory({kind:'ask',form:'work',title}),'slack');
  for(const title of [null,'','[Jira] 確認','[急ぎ] 確認','[PR] 確認','[LINE] 確認'])
    assert.equal(turnCategory({kind:'ask',title,body:null}),'decision');
});

test('Email は題の明示の印だけで判定し、作業より優先する',()=>{
  for(const title of ['[Email] 確認',' [eMAIL の送信] 確認','確認（Email）','確認（[Email]）','確認(email)','確認([Email])'])
    assert.equal(turnCategory({kind:'ask',form:'work',title}),'email',title);
  for(const title of ['メールを送るか','確認 [Email]','確認（Email の送信）'])
    assert.equal(turnCategory({kind:'ask',title,body:'送り先: a@example.com'}),'decision',title);
});

test('許可・マージ、先頭の印、括弧の印、Slack の送り先の順に優先する',()=>{
  assert.equal(turnCategory({kind:'permission',title:'[Email] 確認'}),'permission');
  assert.equal(turnCategory({kind:'merge',title:'[Email] 確認'}),'merge');
  for(const title of ['[Slack][Email] 確認','[Slack] 確認（Email）'])
    assert.equal(turnCategory({kind:'ask',title}),'slack',title);
  for(const title of ['[Email][Slack] 返信','[Email] 返信（Slack）','[Email] 返信','返信（Email）'])
    assert.equal(turnCategory({kind:'ask',body:'# ask/1 '+title+'\n送り先: #general'}),'email',title);
});

test('送信の題と Slack の送り先がそろったときだけ拾う',()=>{
  const judge=(title,to)=>turnCategory({kind:'ask',title,body:'# '+title+'\n## 問い\n- **送り先**：'+to});
  for(const to of ['#pipeline','#online-support','スレッド','本人のDM','Slack'])
    assert.equal(judge('返してよいか',to),'slack',to);
  for(const to of ['admin@example.com','backend#4884','#4884','LINE のスレッド','WhatsApp DM'])
    assert.equal(judge('送ってよいか',to),'decision',to);
  for(const title of ['佐藤さんへの返信（書き直した版）','佐藤さんに返事してよいか','佐藤さんへ予定を伝えてよいか','確認をお願いしてよいか','確認を依頼してよいか','確認を頼んでよいか','都合を聞いてよいか','佐藤さんに催促するか','結果を報告してよいか','文面を直してよいか（急ぎ・[Slack]）'])
    assert.equal(judge(title,'#general'),'slack',title);
  assert.equal(judge('佐藤さんへの返信','顧客のメール'),'decision');
  assert.equal(judge('進めるか','#general'),'decision');
  assert.equal(turnCategory({kind:'ask',title:'返信を送ってよいか'}),'decision');
});

test('ask 番号を除いた最初の見出しを省略せず判定する',()=>{
  const title='あ'.repeat(120);
  for(const suffix of ['（Slack）','を返信してよいか'])
    assert.equal(turnCategory({kind:'ask',title,body:'# ask/1: '+title+suffix+'\n送り先: #general'}),'slack');
  assert.equal(turnCategory({kind:'ask',title:'確認',body:'# ask/2 [マージ] 確認\n## 問い'}),'merge');
});

test('よくある札12件を許可0・マージ2・Slack返信3・判断2・作業5に分ける',()=>{
  const examples=[
    ['work','Actions の変数に共有の設定値を入れる','work'],
    ['question','「優先したい」の返事に、下の文面で返してよいか','slack','送り先: #general（C0XXXXXXX）、スレッド 1700000000.000000'],
    ['work','入金先を申請する（管理画面で見る場所の答えつき）','work'],
    [null,'閉じられる（下書き #11・#12 と worktree を残す）','work'],
    ['work','staging の apply に、ログインと yes を打つ（残りは Claude が流す）','work'],
    ['question','sample-frontend#13 を、承認の条件を飛ばして（bypass で）Claude がマージしてよいか','decision'],
    ['work','納品フォルダを、共有ドライブから落とす','work'],
    ['question','[Slack] 公開されない 3 件を、作った人に知らせてよいか','slack'],
    ['work','[マージ] sample-mobile#14 画面を閉じたとき、一覧も取り直す','merge'],
    ['work','[マージ] sample-backend#15 済んだものを一覧の最後に回す','merge'],
    ['question','退会した人の申請に、申請の番号を残してよいか','decision'],
    ['question','[Slack] 佐藤さんへ、できることと決めてほしい点を返信してよいか','slack'],
  ];
  for(const [form,title,expected,to] of examples){
    const body=to?'# ask/4 '+title+'\n\n## 問い\nこの案でよいですか。\n'+to:null;
    assert.equal(turnCategory({kind:form?'ask':'manual',form,title,body}),expected,title);
  }
});
