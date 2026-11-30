import test from 'node:test';
import assert from 'node:assert/strict';
import { answeredAskNumbers } from '../src/parse/ask.js';
import { parseTaskState } from '../src/parse/task-state.js';
import { parseLedger } from '../src/parse/ledger.js';
import { buildBoard } from '../src/judge/build-board.js';
import { validateBoard } from '../src/contract.js';

const now=new Date('2026-11-30T01:00:00.000Z');
const text=text=>({kind:'text',text});
const stateText='- 段階: 稼働\n- workspace: wD201\n- 主担当: 名前 DEMO-201 / pane wD201:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 1 | 最初 | 受領済み |\n| 2 | 次の作業 | 受領済み |\n| 3 | 現在の作業 | 受領済み |\n';
function sources({numbers=[1],request=2,brief='',reportState='working',reportText='作業中',age=5,agentStatus='idle'}={}) {
  return {ledger:text('## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-201 | 作業中 | デモ | wD201 |\n'),cosState:{kind:'missing'},
    workspaces:{ok:true,stdout:JSON.stringify({result:{workspaces:[{workspace_id:'wD201',number:1,label:'デモ'}]}})},
    agents:{ok:true,stdout:JSON.stringify({result:{agents:[{workspace_id:'wD201',pane_id:'wD201:p1',agent:'claude',name:'DEMO-201',agent_status:agentStatus}]}})},
    tasks:{'DEMO-201':{state:text(stateText),lead:text('demo-session'),brief:text(brief),
      report:text(`1\t${new Date(+now-age*60000).toISOString().replace(/\.\d{3}Z$/, 'Z')}\t3\t${reportState}\twD201:p1\t${reportText}`),
      asks:{kind:'list',omitted:0,files:numbers.map(number=>({name:number+'.md',source:text(`# ask/${number} 問い${number}\n- 依頼: ${request}\n## 問い\n質問${number}\n## 選択肢\n1. 進める\n2. 待つ`)}))}}}};
}
const cardOf=board=>board.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-201');
const build=s=>buildBoard(s,now);

for (const expression of ['ask/1〜6','ask/1~6','ask/1-6','ask/1 から ask/6']) test('回答範囲を展開する: '+expression,()=>{
  assert.deepEqual([...answeredAskNumbers(expression+' への答え: 全部 1')],[1,2,3,4,5,6]);
});
for (const [expression,expected] of [['ask/1、ask/2',[1,2]],['ask/1, 2',[1,2]],['ask/1〜3、ask/5',[1,2,3,5]],['ask/1 への答え: ask/9',[1]]]) test('回答の列挙と「への答え」より前だけを読む: '+expression,()=>{
  assert.deepEqual([...answeredAskNumbers(expression.includes('への答え') ? expression : expression+' への答え')],expected);
});
for (const expression of ['ask/0〜3','ask/6〜1','ask/1〜100','ask/1-999999999','ask/1, x', 'ask/'+Array.from({length:101},(_,i)=>i+1).join(',')]) test('不正または上限超えの回答範囲は採用せず診断する: '+expression.slice(0,25),()=>{
  assert.deepEqual([...answeredAskNumbers(expression+' への答え')],[]);
  const card=cardOf(build(sources({brief:expression+' への答え: 本文は表示しない'})));
  assert.ok(card.diagnostics.includes('brief.md 1 行目: 答えの番号を読めません'));
  assert.ok(card.diagnostics.every(d=>!d.includes('本文は表示しない')));
});
test('依頼表の間のメモは警告だけで、診断に行番号を出す。他の表は厳密なまま',()=>{
  const s=sources({numbers:[]});
  s.tasks['DEMO-201'].state.text=stateText.replace('| 1 | 最初 | 受領済み |','| 1 | 最初 | 受領済み |\n- 許可の確認に関する秘密の記録');
  const parsed=parseTaskState(s.tasks['DEMO-201'].state.text);
  assert.equal(parsed.value.requestsTrusted,true);assert.equal(parsed.value.requestWarnings,1);
  const card=cardOf(build(s));assert.notEqual(card.rule,'10a');
  assert.deepEqual(card.diagnostics,['state.md 8 行目: 表ではない行があります']);
  assert.ok(card.badges.includes('依頼の表に読めない行あり'));
  assert.ok(parseLedger(s.ledger.text+'- 表ではない記録\n').errors.length);
});
test('壊れた表と報告と読めない回答番号は固定文言で最大5件と残り件数を出す',()=>{
  const s=sources({numbers:[]});const t=s.tasks['DEMO-201'];
  t.state.text+='| 4 | 内容 | 不明 |\n| x | 内容 | 不明 |\n';
  t.report.text+='\n秘密の報告本文\n別の秘密';
  t.brief.text='ask/x への答え: 秘密\n# ask/6〜1 への答え\nask/999〜1000 への答え';
  const card=cardOf(build(s));
  assert.deepEqual(card.diagnostics,[
    'state.md 10 行目: 番号か送達を解釈できません','state.md 11 行目: 番号か送達を解釈できません',
    'report.log 2 行目: 報告を解釈できません','report.log 3 行目: 報告を解釈できません',
    'brief.md 1 行目: 答えの番号を読めません','ほか 2 件']);
  assert.equal(card.rule,'10a');
});
test('範囲で6問に回答するとすべて答え済みになる',()=>{
  const card=cardOf(build(sources({numbers:[1,2,3,4,5,6],brief:'ask/1〜6 への答え: 全部 1'})));
  assert.equal(card.asks.filter(a=>!a.answered).length,0);
});
test('依頼1の4問と依頼2の6問に答え、依頼3がworkingなら待ちは0',()=>{
  const s=sources({numbers:[1,2,3,4,5,6,7,8,9,10],brief:'ask/1〜4 への答え: 全部 1\nask/5 から ask/10 への答え: 全部 1'});
  for (const file of s.tasks['DEMO-201'].asks.files.slice(0,4)) file.source.text=file.source.text.replace('依頼: 2','依頼: 1');
  const board=build(s),card=cardOf(board);
  assert.equal(card.asks.filter(a=>!a.answered&&!a.stale).length,0);
  assert.equal(board.turns.length,0);assert.equal(card.rule,'14');assert.equal(card.needsCheck,null);
});
for(const reportState of ['working','need-external','done']) test('古い未回答の問いを待ちから外す: '+reportState,()=>{
  const board=build(sources({reportState})),card=cardOf(board);
  assert.equal(card.asks[0].answered,false);assert.equal(card.asks[0].stale,true);
  assert.equal(board.turns.length,0);assert.notEqual(card.rule,'11');
  assert.ok(card.asks[0].body.includes('質問1'));
});
for(const [reportState,reportText,request] of [['need-user','ask/1.md を確認',2],['working','ask/1 を調査中',2],['working','作業中',null],['working','作業中',3]]) test('現在の報告の参照・不明か現在の依頼の問いは古くしない',()=>{
  const s=sources({reportState,reportText,request});
  if(request===null)s.tasks['DEMO-201'].asks.files[0].source.text=s.tasks['DEMO-201'].asks.files[0].source.text.replace('- 依頼: null\n','');
  const board=build(s),card=cardOf(board);
  assert.equal(card.asks[0].stale,false);assert.equal(board.columns.find(c=>c.key==='your-turn').cards.length,1);
  assert.ok(board.turns.some(t=>t.askFile==='1.md'));
});
for(const [age,needsCheck] of [[5,false],[30,false],[30.01,true],[40,true]]) test('全pane停止でも現在workingの報告から'+age+'分なら規則14',()=>{
  const card=cardOf(build(sources({numbers:[],age})));
  assert.equal(card.rule,'14');assert.equal(card.state,'作業中');assert.equal(card.basis,'report');
  assert.equal(Boolean(card.needsCheck),needsCheck);
  assert.equal(card.reason,'pane は止まっているが、依頼 3 の最新の報告は working（裏の処理を待っている可能性）');
});
test('報告が壊れている・古い依頼・noteなら古い問い判定と規則14に使わない',()=>{
  for(const edit of [t=>{t.report.text+='\n壊れた行';},t=>{t.report.text=t.report.text.replace('\t3\tworking','\t2\tworking');},t=>{t.report.text=t.report.text.replace('\tworking\t','\tnote\t');}]) {
    const s=sources();edit(s.tasks['DEMO-201']);const card=cardOf(build(s));
    assert.equal(card.asks[0].stale,false);assert.notEqual(card.rule,'14');
  }
});
test('契約はstaleとdiagnosticsの必須性と型を検証する',()=>{
  const board=build(sources());assert.deepEqual(validateBoard(board),[]);
  for(const edit of [c=>{delete c.diagnostics;},c=>{c.diagnostics=[1];},c=>{delete c.asks[0].stale;},c=>{c.asks[0].stale='yes';}]) {
    const b=structuredClone(board);edit(cardOf(b));assert.ok(validateBoard(b).length);
  }
});

test('範囲の上端99と100件の列挙を読み、答え以後の番号を拾わない',()=>{
  const range=answeredAskNumbers('ask/98〜99 への答え: ask/1');
  assert.deepEqual([...range],[98,99]);
  const list=answeredAskNumbers('ask/'+Array.from({length:100},(_,i)=>i+1).join(', ')+' への答え');
  assert.equal(list.size,100);assert.equal(list.has(1),true);assert.equal(list.has(100),true);
});
test('stateやreportの読み取り失敗の理由を診断に写さない',()=>{
  const s=sources();
  s.tasks['DEMO-201'].state={kind:'error',reason:'/secret/private/state.md: 秘密'};
  s.tasks['DEMO-201'].report={kind:'error',reason:'/secret/private/report.log: 秘密'};
  const card=cardOf(build(s));
  assert.deepEqual(card.diagnostics,['state.md 1 行目: 依頼の表を解釈できません','report.log 1 行目: 報告を解釈できません']);
  assert.equal(card.asks[0].stale,false);
});
test('次の依頼の送信中には古いworking報告で問いを古い扱いにしない',()=>{
  const s=sources();s.tasks['DEMO-201'].state.text+='| 4 | 次の依頼 | 送信中 |\n';
  const card=cardOf(build(s));
  assert.equal(card.currentRequest,4);assert.equal(card.asks[0].stale,false);assert.equal(card.rule,'11');
});

test('説明文中の回答記法は診断せず、回答行の不正番号だけを診断する',()=>{
  const brief='- 答えを『ask/1〜6 への答え』とまとめて書いた → 直した\n文章の途中で ask/x への答え と説明\n# 説明: ask/x への答え\nask/x への答え: 1\n## ask/6〜1 への答え\n* ask/x への答え\n1. ask/x への答え';
  const card=cardOf(build(sources({brief})));
  assert.deepEqual(card.diagnostics,[
    'brief.md 4 行目: 答えの番号を読めません','brief.md 5 行目: 答えの番号を読めません',
    'brief.md 6 行目: 答えの番号を読めません','brief.md 7 行目: 答えの番号を読めません']);
});
