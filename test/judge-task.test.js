import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLedger } from '../src/parse/ledger.js';
import { parseTaskState } from '../src/parse/task-state.js';
import { currentRequest } from '../src/judge/current-request.js';
import { parseReportLog } from '../src/parse/report-log.js';
import { parseHerdr } from '../src/parse/herdr.js';
const judge = await import('../src/judge/judge-task.js').catch(() => null);
const fixture = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
function input() {
  const agents = parseHerdr(fixture('agents.json'), 'agents').value;
  agents[0].agent_status = 'idle';
  return {row: parseLedger(fixture('ledger.md')).value.rows[0], state: parseTaskState(fixture('state.md')).value,
    reports: parseReportLog('1\t2026-11-27T15:26:04+0900\t1\tdone\tw1BB:p1\t終了'),
    lead: 'fixture-session', herdr: {ok: true, agents, workspaces: parseHerdr(fixture('workspaces.json'), 'workspaces').value}};
}
const cleanup = d => { d.state.requests[0].summary = '閉じる前の片付け（worktree と作業ファイルを消す）'; };
const run = data => { assert.ok(judge, 'judge-task が未実装'); return judge.judgeTask(data); };
const cases = [
  ['0', 'Herdr失敗は台帳を保つ', d => {d.herdr.ok = false;}, '作業中'],
  ['1', '下書きは照合しない', d => {d.row.ledgerStateRaw = '下書き'; d.state = null;}, '下書き'],
  ['2', 'stateが不明なら保留', d => {d.state = null;}, '作業中'],
  ['3', 'workspaceが不一致なら保留', d => {d.state.workspace = 'other';}, '作業中'],
  ['4', '完了でworkspaceが消えたら片付け待ち', d => {d.row.ledgerStateRaw = '完了'; d.herdr.workspaces = [];}, '完了'],
  ['5', '完了でworkspaceが残っていれば完了', d => {d.row.ledgerStateRaw = '完了';}, '完了'],
  ['6', '主担当がいなければ迷子', d => {d.herdr.agents = [];}, '迷子'],
  ['7', 'unknownは保留', d => {d.herdr.agents[0].agent_status = 'unknown';}, '作業中'],
  ['8', 'blockedはあなた待ち', d => {d.herdr.agents[0].agent_status = 'blocked';}, 'あなた待ち'],
  ['9', 'workingは作業中', d => {d.herdr.agents[0].agent_status = 'working';}, '作業中'],
  ['10a', '依頼表が不明なら保留', d => {d.state.requestsTrusted = false;}, '作業中'],
  ['10b', 'need-userはあなた待ち', d => {d.reports.value[0].state = 'need-user';}, 'あなた待ち'],
  ['10c', 'need-externalは外部待ち', d => {d.reports.value[0].state = 'need-external';}, '外部待ち'],
  ['10d', '片付けの依頼のdoneで未送信なしなら完了', cleanup, '完了'],
  ['10g', '作業の依頼のdoneは作業中のまま', () => {}, '作業中'],
  ['10e', 'doneでも未送信ありなら保留', d => {d.state.requests.push({number: 2, delivery: '未送信'});}, '作業中'],
  ['10f', 'workingの報告なら保留', d => {d.reports.value[0].state = 'working';}, '作業中'],
];
for (const [rule, label, edit, state] of cases) test(`判定 ${rule}: ${label}`, () => {
  const data = input(); edit(data); const result = run(data);
  assert.equal(result.rule, rule === '10f' ? '14' : rule); assert.equal(result.state, state);
});
test('判定10: idle/doneだけの集合で報告判定へ進む', () => {
  const d = input(); cleanup(d); d.herdr.agents.push({...d.herdr.agents[0], name: '隣', pane_id: 'w1BB:p2', agent_status: 'done'});
  assert.equal(run(d).rule, '10d');
});
test('unknownはblockedより優先し、blockedはworkingより優先する', () => {
  const d = input(); d.herdr.agents[0].agent_status = 'blocked';
  d.herdr.agents.push({...d.herdr.agents[0], name: '隣', pane_id: 'w1BB:p2', agent_status: 'unknown'});
  assert.equal(run(d).rule, '7'); d.herdr.agents.at(-1).agent_status = 'working'; assert.equal(run(d).rule, '8');
});
test('未知のpane状態もunknownとしてblockedより先に保留する', () => {
  const d = input();
  d.herdr.agents[0].agent_status = 'blocked';
  d.herdr.agents.push({...d.herdr.agents[0], name: '隣', pane_id: 'w1BB:p2', agent_status: 'new-status'});
  const r = judge.judgePanes({...d, panes: d.herdr.agents.filter(a => a.workspace_id === 'w1BB')});
  assert.equal(r.rule, '7');
  assert.equal(r.state, '作業中');
  assert.ok(r.needsCheck);
});
test('重複名・pane違い・agent違い・session違いは主担当と認めない', () => {
  for (const change of [d => d.herdr.agents.push({...d.herdr.agents[0]}), d => {d.herdr.agents[0].pane_id = 'w1BB:p2';},
    d => {d.herdr.agents[0].agent = 'codex';}, d => {d.herdr.agents[0].agent_session = 'other';}]) {
    const d = input(); change(d); assert.equal(run(d).rule, '6');
  }
});
test('依頼2の壊れた行を落として依頼1のdoneを採らない', () => {
  const d = input(); d.state = parseTaskState(fixture('state.md') + '| 2 | 追加 | 壊れた送達 | |\n').value;
  const r = run(d); assert.equal(r.rule, '10a'); assert.notEqual(r.state, '完了'); assert.ok(r.needsCheck);
});
test('依頼表の途中にある区切り風の破損行でも古いdoneを採らない', () => {
  const d = input();
  d.state = parseTaskState(fixture('state.md') + '| --- | --- | --- | --- |\n').value;
  const r = run(d);
  assert.equal(r.rule, '10a');
  assert.equal(r.state, '作業中');
  assert.ok(r.needsCheck);
});
test('報告の最終行が壊れていたら直前のdoneを採らない', () => {
  const d = input(); d.reports.errors.push({line: 2, message: '壊れた行'});
  assert.equal(run(d).rule, '10a');
  d.herdr.agents[0].agent_status = 'working'; assert.ok(run(d).badges.includes('報告に読めない行あり'));
});
test('別workspaceのblockedを採らず、focusも無効にする', () => {
  const d = input(); d.row.workspace = 'w1AV'; d.herdr.agents[2].agent_status = 'blocked';
  const r = run(d); assert.equal(r.rule, '3'); assert.equal(r.canFocus, false); assert.equal(r.state, '作業中');
});
test('paneの空集合は報告判定に進めない', () => {
  assert.ok(judge); const d = input();
  const r = judge.judgePanes({...d, panes: []}); assert.ok(r.needsCheck); assert.notEqual(r.state, '完了');
});
test('現在より前の依頼のdone、noteだけ、現在依頼なしは10f', () => {
  for (const change of [d => {d.state.requests[0].number = 2;}, d => {d.reports.value[0].state = 'note';}, d => {d.state.requests = [];}]) {
    const d = input(); change(d); assert.equal(run(d).rule, '10f');
  }
});
test('不明な台帳状態は作業中の列に保ち要確認にする', () => {
  const d = input(); d.row.ledgerStateRaw = '不明'; d.herdr.ok = false;
  const r = run(d); assert.equal(r.state, null); assert.equal(r.column, 'working'); assert.ok(r.needsCheck);
});
test('中止予定の消失workspaceは片付け待ち、台帳の要確認も保持する', () => {
  const d = input(); d.state.phase = '中止予定'; d.herdr.workspaces = []; d.row.nextAction = '要確認: 理由';
  const r = run(d); assert.equal(r.rule, '4'); assert.equal(r.column, 'done'); assert.ok(r.needsCheck); assert.ok(r.badges.includes('片付け待ち'));
});
test('lead空でagent_sessionありなら迷子にせず要確認にする', () => {
  for (const lead of [null, '', '   ']) {
    const d = input(); d.lead = lead; d.herdr.agents[0].agent_session = 'session';
    const r = run(d);
    assert.equal(r.rule, '6'); assert.equal(r.state, '作業中');
    assert.equal(r.needsCheck, 'lead が読めない');
  }
});
test('agent_sessionがnull・空文字なら省略と同じく主担当として認める', () => {
  for (const session of [null, '']) {
    const d = input(); cleanup(d); d.herdr.agents[0].agent_session = session;
    assert.equal(run(d).rule, '10d');
  }
});
test('leadはsession省略時も読める必要があり、一致しない値は迷子にする', () => {
  const d = input(); d.lead = null;
  assert.equal(run(d).needsCheck, 'lead が読めない');
  d.lead = 'readable'; d.herdr.agents[0].agent_session = 'different';
  assert.equal(run(d).state, '迷子');
});
test('判定4の中止予定は完了列で中止の印を付ける', () => {
  const d = input(); d.state.phase = '中止予定'; d.herdr.workspaces = [];
  const r = run(d);
  assert.equal(r.rule, '4'); assert.equal(r.column, 'done');
  assert.deepEqual(r.badges, ['片付け待ち', '中止']);
  d.state.phase = '稼働'; d.row.ledgerStateRaw = '完了';
  assert.deepEqual(run(d).badges, ['片付け待ち']);
});
test('作業の依頼のdoneは作業中列で、報告を根拠にし、要確認にしない', () => {
  const d = input(); d.row.ledgerStateRaw = '外部待ち';
  const r = run(d);
  assert.equal(r.rule, '10g'); assert.equal(r.state, '作業中'); assert.equal(r.column, 'working');
  assert.equal(r.basis, 'report'); assert.equal(r.needsCheck, null);
});
test('片付けの判定は現在の依頼の中身で見る（前の依頼が片付けでも採らない）', () => {
  const d = input(); cleanup(d);
  d.state.requests.push({number: 2, summary: '追加の修正', delivery: '受領済み'});
  d.reports = parseReportLog('1\t2026-11-27T15:26:04+0900\t1\tdone\tw1BB:p1\t片付け済み\n2\t2026-11-27T16:00:00+0900\t2\tdone\tw1BB:p1\t修正済み');
  assert.equal(run(d).rule, '10g');
  d.state.requests.push({number: 3, summary: '閉じる前の片付け', delivery: '送信済み'});
  d.reports = parseReportLog('1\t2026-11-27T16:10:00+0900\t3\tdone\tw1BB:p1\t片付けた');
  assert.equal(run(d).rule, '10d');
});
test('片付けの語が先頭に無ければ片付けの依頼と見なさない', () => {
  const d = input(); d.state.requests[0].summary = '依頼の後に閉じる前の片付け';
  assert.equal(run(d).rule, '10g');
});

for (const [rule,label,edit] of cases) test('規則11を既存判定 '+rule+' のあとに当てる',()=>{
  const d=input(); edit(d); const before=run(d);
  const after=run({...d,asks:[{number:2}]});
  if (['working','external'].includes(before.column)) {
    assert.equal(after.rule,'11'); assert.equal(after.state,'あなた待ち');
    assert.equal(after.basis,'ask'); assert.equal(after.needsCheck,before.needsCheck);
    assert.deepEqual(after.badges,before.badges); assert.match(after.reason,new RegExp('規則 '+rule));
  } else assert.deepEqual(after,before);
});

// 元の規則を変えず、最後に問いと最新の依頼を重ねる。
test('作業中の問いは規則11、答え済みなら規則9、問いなしのneed-userは規則12', () => {
  const d=input(); d.herdr.agents[0].agent_status='working';
  d.reports.value[0].state='need-user'; d.reports.value[0].text='ask/2.md を確認';
  d.asks=[{number:2,answered:false}];
  assert.equal(run(d).rule,'11');
  d.asks[0].answered=true; assert.equal(run(d).rule,'9');
  d.reports.value[0].text='手作業をお願いします';
  const r=run(d); assert.equal(r.rule,'12'); assert.equal(r.column,'your-turn'); assert.equal(r.basis,'report');
  assert.equal(r.reason,'作業している pane があるが、依頼 1 の最新の報告が need-user。もとの判定: 規則 9（作業している pane がある）');
});
test('停止中の答え済み参照と次の依頼の送信中は規則13、未知の問いはneed-userのまま', () => {
  const d=input(); d.reports.value[0].state='need-user'; d.reports.value[0].text='ask/2 と ask/3.md';
  d.asks=[{number:2,answered:true},{number:3,answered:true}];
  let r=run(d); assert.equal(r.rule,'13'); assert.equal(r.column,'working'); assert.equal(r.basis,'ask');
  d.asks.pop(); assert.equal(run(d).rule,'10b');
  d.state.requests.push({number:2,delivery:'送信中'}); assert.equal(run(d).rule,'13');
});
test('信頼できない依頼・報告、note、別依頼では規則12を適用しない', () => {
  for (const edit of [d=>{d.state.requestsTrusted=false;},d=>d.reports.errors.push({message:'破損'}),d=>{d.reports.value[0].state='note';},d=>{d.reports.value[0].request=2;}]) {
    const d=input(); d.herdr.agents[0].agent_status='working'; d.reports.value[0].state='need-user'; edit(d);
    assert.equal(run(d).rule,'9');
  }
});
test('過去の読めない送達は警告だけ、現在以降・重複・不正番号は規則10a', () => {
  for (const [extra,trusted,rule] of [
    ['| 2 | 古い | 不明 | |',true,'10g'],['| 4 | 新しい | 不明 | |',false,'10a'],
    ['| x | 不明 | 不明 | |',false,'10a'],['| 3 | 重複 | 不明 | |',false,'10a'],
    ['| 2 | 古い | 不明 | |\n| 2 | 重複 | 不明 | |',false,'10a'],
    ['| 2 | 列不足 |',false,'10a'],['読めない行',true,'10g']]) {
    const d=input(); d.state=parseTaskState(fixture('state.md').replace('| 1 |','| 3 |')+'\n'+extra+'\n').value;
    d.reports.value[0].request=3;
    assert.equal(d.state.requestsTrusted,trusted,extra); assert.equal(run(d).rule,rule,extra);
    if (trusted) {assert.equal(d.state.requestWarnings,1);assert.ok(run(d).badges.includes('依頼の表に読めない行あり'));}
  }
});
test('取り消しは現在の依頼と未送信に含めない', () => {
  const d=input(); cleanup(d);
  d.state=parseTaskState(fixture('state.md').replace('CoS の Kanban 風ボード（読み取り専用の Web 画面）を作る','閉じる前の片付け')+'| 2 | ask/1 への答え | 取り消し（pane で回答済み） | |\n').value;
  assert.equal(run(d).rule,'10d');
});

test('規則13は未送信・送信中の依頼の札を既存の札と共に残す',()=>{
  for (const delivery of ['未送信','送信中','送信済み','取り消し']) {
    const d=input();d.reports.value[0].state='need-user';d.reports.value[0].text='ask/2';
    d.asks=[{number:2,answered:true}];d.state.requestWarnings=1;
    d.state.requests.push({number:2,delivery});
    if (delivery==='送信済み') d.reports.value[0].request=2;
    const r=run(d);
    assert.equal(r.rule,'13');
    assert.ok(r.badges.includes('依頼の表に読めない行あり'));
    assert.equal(r.badges.includes('未送信の依頼あり'),['未送信','送信中'].includes(delivery));
  }
});
test('判定 5a: 完了でも中止予定でもなくworkspaceが消えたら台帳の状態を変えずCoSの確認待ちにする', () => {
  const d = input(); d.herdr.workspaces = []; d.herdr.agents = [];
  const r = run(d);
  assert.equal(r.rule, '5a'); assert.equal(r.state, '作業中'); assert.equal(r.basis, 'ledger');
  assert.match(r.needsCheck, /workspace が閉じられた/);
  d.row.ledgerStateRaw = 'あなた待ち'; assert.equal(run(d).state, 'あなた待ち');
});
test('判定 10h: 中止予定のdoneは片付けを送らず台帳の状態のままworkspaceが閉じられるのを待つ', () => {
  const d = input(); d.state.phase = '中止予定';
  const r = run(d);
  assert.equal(r.rule, '10h'); assert.equal(r.state, '作業中'); assert.equal(r.basis, 'ledger');
  assert.ok(r.badges.includes('中止'));
  assert.match(r.needsCheck, /workspace が閉じられるのを待つ/);
});
test('中止予定でも未送信の依頼があれば10e、片付けの依頼のdoneなら10dを先に当てる', () => {
  const d = input(); d.state.phase = '中止予定'; d.state.requests.push({number: 2, delivery: '未送信'});
  assert.equal(run(d).rule, '10e');
  const c = input(); c.state.phase = '中止予定'; cleanup(c);
  assert.equal(run(c).rule, '10d');
});

test('常駐の印は「はい」とその注記だけを受け付ける',()=>{
  for(const value of ['', 'いいえ','yes','はいです','はい','はい（夜間）','はい 注記']){
    const parsed=parseTaskState((value?'- 常駐: '+value+'\n':'')+fixture('state.md'));
    assert.deepEqual(parsed.errors,[]);
    assert.equal(parsed.value.resident,['はい','はい（夜間）','はい 注記'].includes(value));
  }
});

test('記録の後ろの依頼52〜55を読み、現在の依頼を55にする',()=>{
  const base=fixture('state.md').replace('| 1 |','| 51 |');
  const {value,errors}=parseTaskState(base+'## 記録\n作業の履歴\n'+
    '| 52 | 調査 | 送信済み | 16:00 |\n| 53 | 確認 | 受領済み | 16:10 |\n'+
    '| 54 | 再調査 | 取り消し（不要） | 16:20 |\n| 55 | 修正 | 送信済み | 16:30 |');
  assert.equal(currentRequest(value),55);
  assert.deepEqual(value.requests.map(r=>r.number),[51,52,53,54,55]);
  assert.equal(value.requests[3].reason,'不要');
  assert.deepEqual(errors,[]);
});

test('依頼表の中外で重複した番号は両方の行でエラーにする',()=>{
  const base=fixture('state.md'),line=base.trimEnd().split('\n').length;
  const {value,errors}=parseTaskState(base+'## 記録\n| 1 | 再送 | 送信済み | 16:00 |\n| 2 | 次 | 受領済み | 16:10 |');
  assert.deepEqual(errors.map(e=>[e.scope,e.line]),[['requests',line],['requests',line+2]]);
  assert.deepEqual(value.requests.map(r=>r.number),[2]);
  assert.equal(value.requestsTrusted,false);
  assert.equal(run({...input(),state:value}).rule,'10a');
});

test('表外の受領済み依頼より古い不明な送達は警告にとどめる',()=>{
  const {value,errors}=parseTaskState(fixture('state.md')+'| 2 | 古い | 不明 | |\n## 記録\n| 3 | 次 | 受領済み | |');
  assert.deepEqual(errors.map(e=>e.scope),['request-warning']);
  assert.equal(value.requestWarnings,1);
  assert.equal(currentRequest(value),3);
});

test('記録の別表や番号の不正な行は警告なしで無視し、台帳は節内だけを読む',()=>{
  const base=fixture('state.md');
  assert.deepEqual(parseTaskState(base+'## 記録\n| 2 | 送信済み |\n| 3 | a | 記録 | b |\n| 0 | a | 受領済み | b |\n'),parseTaskState(base));
  const ledger='## 進行中\n| ID | 状態 |\n| --- | --- |\n| DEMO-1 | 作業中 |\n';
  assert.deepEqual(parseLedger(ledger+'## 記録\n| DEMO-2 | 完了 |'),parseLedger(ledger));
});

test('節外の依頼も各送達とエスケープした区切りを表内と同じに読む',()=>{
  const base=fixture('state.md');
  for(const delivery of ['送信済み','受領済み','送信中','未送信','取り消し','取り消し（不要）']){
    const row='| 2 | a\\|b | '+delivery+' | c |';
    assert.deepEqual(parseTaskState(base+'# 記録\n'+row),parseTaskState(base+row));
  }
});

test('常駐の見張りは10i、未回答なら11で常駐の札を付ける',()=>{
  for(const state of ['need-external','done']){
    const d=input();d.state.resident=true;d.reports.value[0].state=state;
    const r=run(d);
    assert.deepEqual([r.rule,r.column,r.state,r.basis,r.badges],['10i','resident','外部待ち','report',[]]);
    d.asks=[{number:1,answered:false}];
    const pending=run(d);
    assert.deepEqual([pending.rule,pending.column,pending.badges],['11','your-turn',['常駐']]);
  }
});

test('常駐でも片付け・中止・未送信・paneと作業報告の規則を優先する',()=>{
  for(const [rule,change] of [
    ['10d',cleanup],['10h',d=>d.state.phase='中止予定'],
    ['10e',d=>d.state.requests.push({number:2,delivery:'未送信'})],
    ['10c',d=>{cleanup(d);d.reports.value[0].state='need-external';}],
    ['10c',d=>{d.state.phase='中止予定';d.reports.value[0].state='need-external';}],
    ['9',d=>d.herdr.agents[0].agent_status='working'],['8',d=>d.herdr.agents[0].agent_status='blocked'],
    ['14',d=>d.reports.value[0].state='working'],['10b',d=>d.reports.value[0].state='need-user'],
    ['10f',d=>d.reports.value=[]],
  ]){
    const d=input();d.state.resident=true;change(d);
    const r=run(d);assert.equal(r.rule,rule);assert.equal(r.badges.filter(b=>b==='常駐').length,1);
  }
});

test('常駐の値は同じ行の空白だけを読み飛ばす',()=>{
  for(const gap of ['\n',' \r\n','\t　']){
    assert.equal(parseTaskState('- 常駐:'+gap+'はい\n'+fixture('state.md')).value.resident,gap==='\t　');
  }
});

for(const divider of ['| :--- | --- | ---: | --- |','| - | - | - | - |','-- | :-- | --: | --','--- | --- | --- | ---']){
  test('記録の別表を除き、空行後の追記だけを拾う '+divider,()=>{
    const {value}=parseTaskState(fixture('state.md')+'## 記録\n| ID | 内容 | 状態 | 日時 |\n'+
      divider+'\n| 9 | 他 | 送信済み | 昨日 |\n| 10 | 他 | 受領済み | 今日 |\n\n| 2 | 次 | 送信済み | 今日 |');
    assert.deepEqual(value.requests.map(r=>r.number),[1,2]);
  });
}

test('依頼の表では短い区切り行を認めない',()=>{
  assert.equal(parseTaskState('## 依頼\n| 番号 | 送達 |\n| -- | -- |\n| 1 | 送信済み |').value.requestsTrusted,false);
});

test('workspaceの行末に空白が2個あっても閉じた・未作成・IDを判定する',()=>{
  for(const [raw,id,closed] of [['（閉じた）','',true],['（未作成）','',false],['w1AV','w1AV',false]]){
    const {value}=parseTaskState(fixture('state.md').replace(/^- workspace:.+$/m,'- workspace: '+raw+'  '));
    assert.deepEqual([value.workspace,value.closed,value.structureTrusted],[id,closed,true],raw);
  }
});

function sleeping(){
  const d=input();
  d.row=parseLedger(fixture('ledger.md').replace('w1BB','（閉じた）')).value.rows[0];
  d.state=parseTaskState('- 常駐: はい\n'+fixture('state.md').replace(/^- workspace:.+$/m,'- workspace: （閉じた）')).value;
  cleanup(d);
  return d;
}

test('閉じたworkspaceは空IDとclosedにし、未作成との不一致は3',()=>{
  const d=sleeping();
  for(const source of [d.row,d.state])assert.deepEqual([source.workspace,source.closed],['',true]);
  for(const source of [input().row,input().state])assert.equal(source.closed,false);
  assert.equal(d.state.structureTrusted,true);
  d.state=parseTaskState(fixture('state.md').replace(/^- workspace:.+$/m,'- workspace: （未作成）')).value;
  assert.equal(run(d).rule,'3');
});

test('眠る常駐は片付けdoneでも5b、未回答は11、Herdr失敗は0、完了と中止は4、通常は5a',()=>{
  const d=sleeping(),r=run(d);
  assert.deepEqual([r.rule,r.state,r.column,r.basis,r.needsCheck,r.canFocus],['5b','外部待ち','resident','ledger',null,false]);
  const pending=run({...d,asks:[{number:1,answered:false}]});
  assert.deepEqual([pending.rule,pending.column,pending.badges],['11','your-turn',['常駐']]);
  assert.equal(run({...d,herdr:{ok:false}}).rule,'0');
  assert.equal(run({...d,row:{...d.row,ledgerStateRaw:'完了'}}).rule,'4');
  assert.equal(run({...d,state:{...d.state,phase:'中止予定'}}).rule,'4');
  d.state.resident=false;
  assert.equal(run(d).rule,'5a');
});

test('5bは未送信・送信中や依頼・報告の読み取り失敗でも常駐列で要確認',()=>{
  for(const delivery of ['未送信','送信中']){
    const d=sleeping();
    d.state.requests.push({number:2,delivery});
    const r=run(d);
    assert.deepEqual([r.column,r.needsCheck,r.badges],['resident','閉じて眠っている常駐に未送信の依頼がある（起こして送る）',['未送信の依頼あり']]);
  }
  const d=sleeping();
  d.state.requestsTrusted=false;
  assert.equal(run(d).needsCheck,'依頼の表または報告を解釈できない');
  d.state.requestsTrusted=true;
  d.reports.errors.push({});
  assert.equal(run(d).needsCheck,'依頼の表または報告を解釈できない');
});
