import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildBoard} from '../src/judge/build-board.js';
import {validateBoard} from '../src/contract.js';
const checks=await import('../src/check/checks.js').catch(()=>null);
const now=new Date('2026-12-01T01:00:00Z'),at=ms=>new Date(+now-ms).toISOString();
const extras=()=>({watch:{ok:true,pid:null,alive:false,startedAt:null},events:{ok:true,used:false,batches:[],seen:new Map()},slackWatch:{ok:true,enabled:false,at:null},lastCheck:{ok:true,at:null},archive:{ok:true,ids:[]}});
const input=()=>({now,ledger:{value:{rows:[{id:'DEMO-101'}]},errors:[]},herdr:{ok:true},tasks:[],cosRecords:[],slack:{source:null,seen:new Map()},extras:extras()});
function run(s=input()){assert.ok(checks,'runChecks が未実装');return checks.runChecks(s);}
const kinds=s=>run(s).map(c=>[c.kind,c.id]);
test('初回・見張り未使用は空、同じ材料から毎回同じ結果を返す',()=>{assert.deepEqual(run(),[]);const s=input();s.extras.events.used=true;assert.deepEqual(kinds(s),[['watch-dead','-']]);assert.deepEqual(run(s),run(s));});
test('見張りは5分を超え、最後の控えも古い場合のみ停止とする',()=>{
 const s=input();s.extras.watch={ok:true,pid:123,alive:false,startedAt:at(300000)};assert.deepEqual(run(s),[]);
 s.extras.watch.startedAt=at(300001);assert.deepEqual(kinds(s),[['watch-dead','-']]);
 s.extras.events.batches=[{id:'abcdef01',emittedAt:at(1),keys:[]}];assert.deepEqual(run(s),[]);
 s.extras.events.batches=[];s.extras.watch.alive=true;assert.deepEqual(run(s),[]);
});
test('Slack監視と実行間隔の閾値、初回・無効時は出さない',()=>{
 const s=input();s.extras.slackWatch={ok:true,enabled:true,at:null};s.extras.lastCheck.at=at(180001);
 assert.deepEqual(kinds(s),[['slack-watch-stale','-'],['check-gap','-']]);
 s.extras.slackWatch.at=at(300000);s.extras.lastCheck.at=at(180000);assert.deepEqual(run(s),[]);
 s.extras.slackWatch.at=at(300001);assert.equal(run(s)[0].kind,'slack-watch-stale');
});
test('読めない台帳・Herdr・非下書きタスクをID順で数え、本文は出さない',()=>{
 const s=input();s.ledger.errors=[{message:'秘密'}];s.herdr.ok=false;
 s.tasks=[{id:'DEMO-103',draft:true,stateTrusted:false,reportsReadable:false},{id:'DEMO-102',draft:false,stateTrusted:true,reportsReadable:false},{id:'DEMO-101',draft:false,stateTrusted:false,reportsReadable:true}];
 assert.deepEqual(kinds(s),[['unreadable','DEMO-101'],['unreadable','DEMO-102'],['unreadable','herdr'],['unreadable','ledger']]);assert.doesNotMatch(JSON.stringify(run(s)),/秘密/);
});
test('控えは古さ・未確認の鍵・在籍IDを照合し、全鍵確認済みなら鳴らさない',()=>{
 const s=input();s.extras.events.batches=[{id:'abcdef01',emittedAt:at(600001),keys:['report:DEMO-101:1:time','report:removed:1:time']}];
 assert.deepEqual(kinds(s),[['batch-pending','abcdef01']]);
 s.extras.events.seen.set('report:DEMO-101:1:time',1);assert.deepEqual(run(s),[]);
 s.extras.events.batches[0].keys=['ask:cos:1:time'];assert.equal(run(s)[0].kind,'batch-pending');
 s.extras.events.batches[0].emittedAt=at(600000);assert.deepEqual(run(s),[]);
});
test('archiveとのID重複と部分的な検査失敗を同時に返す',()=>{
 const s=input();s.extras.archive.ids=['DEMO-101','removed'];s.extras.lastCheck={ok:false,reason:'check-last.json が不正です'};
 assert.deepEqual(kinds(s),[['check-error','-'],['id-reused','DEMO-101']]);
});
const text=text=>({kind:'text',text});
const fixture=name=>readFileSync(new URL('./fixtures/'+name,import.meta.url),'utf8');
const sources=()=>({ledger:text(fixture('ledger.md')),cosState:text(fixture('cos.state')),workspaces:{ok:true,stdout:fixture('workspaces.json')},agents:{ok:true,stdout:fixture('agents.json')},tasks:Object.fromEntries(['DEMO-101','cos-board-261127-init'].map(id=>[id,{state:text(fixture('cos/tasks/'+id+'/state.md')),report:text(fixture('cos/tasks/'+id+'/report.log'))}]))});
test('checkなしの出力を保持し、checkの行を同じ判定でボードと帯へ出す',()=>{
 const s=sources(),old=buildBoard(s,now);assert.equal('checks' in old,false);
 const e=extras();e.events.used=true;const board=buildBoard(s,now,{check:{extras:e}});
 assert.deepEqual(board.checks,[{kind:'watch-dead',id:'-',message:run({...input(),extras:e})[0].message}]);assert.ok(board.alerts.some(a=>a.level==='error'&&a.message==='見落としの検査: - '+board.checks[0].message));
 const {checks:rows,...rest}=board;rest.alerts=rest.alerts.filter(a=>!a.message.startsWith('見落としの検査: '));assert.deepEqual(rest,old);assert.deepEqual(validateBoard(board),[]);
 assert.ok(validateBoard({...board,checks:[{kind:'invalid',id:1,message:null}]}).length);
});
test('検査の例外を空の結果にせずcheck-errorとerrorの帯にする',()=>{
 const e=extras();Object.defineProperty(e,'watch',{get(){throw Error('検査失敗');}});const board=buildBoard(sources(),now,{check:{extras:e}});
 assert.equal(board.checks?.[0].kind,'check-error');assert.ok(board.alerts.some(a=>a.level==='error'&&a.message.startsWith('見落としの検査: ')));
});
test('buildBoard は受け箱の unreadable を checks と警告帯の両方に出す',()=>{
 const e=extras();e.inbox={ok:true,unreadable:true,items:[]};
 const board=buildBoard(sources(),now,{check:{extras:e}});
 assert.ok(board.checks.some(row=>row.kind==='unreadable'&&row.id==='inbox'));
 assert.ok(board.alerts.some(a=>a.level==='warn'&&/inbox .*受け箱.*読めません/.test(a.message)));
});
test('unreadableを帯に重複させず、帯は上限で残りの件数をまとめる',()=>{
 const s=sources();s.tasks={};const e=extras();e.archive.ids=['DEMO-101','cos-board-261127-init'];e.events.used=true;
 const board=buildBoard(s,now,{check:{extras:e,limits:{bandLines:2}}});assert.equal(board.checks.filter(c=>c.kind==='unreadable').length,2);
 assert.deepEqual(board.alerts.filter(a=>a.message.startsWith('見落としの検査: ')).map(a=>a.level),['error','warn']);assert.match(board.alerts.at(-1).message,/ほか 2 件/);
});
const task=(extra={})=>({id:'DEMO-101',draft:false,done:false,rule:'9',workspace:'w1AV',workspacePresent:true,leadMissing:false,stateTrusted:true,reportsReadable:true,currentRequest:1,currentReport:null,latestReport:null,reports:[],asks:[],records:[],reportText:'',stateText:'',briefText:'',...extra});
const report=(state='done',elapsed=600001,extra={})=>({seq:1,at:at(elapsed),request:1,state,pane:'w1AV:p1',text:'秘密の本文',...extra});
const ofKind=(s,kind)=>run(s).filter(row=>row.kind===kind);
const withTask=t=>({...input(),tasks:[t]});
test('need-user-no-askは時間待ちなしで今の依頼番号以上の最新状態報告を調べる',()=>{
 const r=report('need-user',0),t=task({latestReport:r}),s=withTask(t);
 assert.deepEqual(ofKind(s,'need-user-no-ask').map(row=>row.id),['DEMO-101']);
 t.currentRequest=2;assert.deepEqual(ofKind(s,'need-user-no-ask'),[]);
 t.currentRequest=1;t.latestReport={...r,text:'ask/1.md を確認'};t.asks=[{number:1,error:null}];assert.deepEqual(ofKind(s,'need-user-no-ask'),[]);
 t.latestReport={...r,text:'ask/1.md と ask/2'};assert.equal(ofKind(s,'need-user-no-ask').length,1);
 t.asks.push({number:2,error:'読めません'});assert.equal(ofKind(s,'need-user-no-ask').length,1);t.asks[1].error=null;assert.deepEqual(ofKind(s,'need-user-no-ask'),[]);
 for(const extra of [{draft:true},{done:true},{latestReport:{...r,request:0}},{latestReport:report('working',0)}])assert.deepEqual(ofKind(withTask(task({latestReport:r,...extra})),'need-user-no-ask'),[]);
 assert.equal(ofKind(withTask(task({latestReport:r,currentRequest:null})),'need-user-no-ask').length,1);assert.doesNotMatch(JSON.stringify(run(s)),/秘密の本文/);
});
for(const [kind,rule,state,limit] of [['cleanup-unsent','10g','done',600000],['ledger-not-done','10d','done',120000],['stalled','14','working',1800000]])test(kind+'は最終規則と現在の依頼の報告で判定し閾値ちょうどは出さない',()=>{
 for(const elapsed of [limit-1,limit,limit+1]){const t=task({rule,currentReport:report(state,elapsed)});assert.equal(ofKind(withTask(t),kind).length,elapsed>limit?1:0);}
 const t=task({rule,currentReport:report(state,limit+1),latestReport:report('note',0)}),s=withTask(t);assert.equal(ofKind(s,kind).length,1);
 t.rule='11';assert.deepEqual(ofKind(s,kind),[]);t.rule=rule;t.currentReport=report(state,0);assert.deepEqual(ofKind(s,kind),[]);
 t.currentReport=report('need-external',limit+1);assert.deepEqual(ofKind(s,kind),[]);t.currentReport=null;assert.deepEqual(ofKind(s,kind),[]);
});
test('workspace-missingは有効なIDと完全に読めたHerdrだけを使い、下書きは数えない',()=>{
 const t=task({workspacePresent:false}),s=withTask(t);assert.deepEqual(ofKind(s,'workspace-missing').map(row=>row.id),['DEMO-101']);
 t.workspacePresent=true;assert.deepEqual(ofKind(s,'workspace-missing'),[]);t.workspacePresent=false;t.draft=true;assert.deepEqual(ofKind(s,'workspace-missing'),[]);
 t.draft=false;for(const workspace of ['',null,'-','bad:id']){t.workspace=workspace;assert.deepEqual(ofKind(s,'workspace-missing'),[]);}
 t.workspace='w1AV';s.herdr.ok=false;assert.deepEqual(ofKind(s,'workspace-missing'),[]);s.herdr.ok=true;t.workspacePresent=null;assert.deepEqual(ofKind(s,'workspace-missing'),[]);
});
const acked=elapsed=>({number:1,open:{},answer:{withdrawn:false},ack:{at:at(elapsed)}});
test('ack-not-appliedはaskStateとack時刻でタスクとcosを調べ15分ちょうどは出さない',()=>{
 for(const elapsed of [899999,900000,900001]){const s=withTask(task({records:[acked(elapsed)]}));s.cosRecords=[acked(elapsed)];assert.deepEqual(ofKind(s,'ack-not-applied').map(row=>row.id),elapsed>900000?['cos','DEMO-101']:[]);}
 for(const extra of [{applied:{}},{answer:{withdrawn:true}},{ack:null},{error:'読めません'}])assert.deepEqual(ofKind(withTask(task({records:[{...acked(900001),...extra}]})),'ack-not-applied'),[]);
 const s=withTask(task({records:[acked(900001),{...acked(900001),number:2}]}));assert.equal(ofKind(s,'ack-not-applied').length,2);assert.match(ofKind(s,'ack-not-applied')[1].message,/ask\/2/);
});
const slackRecord=(extra={})=>({id:'C0DEMO0001:1796088188.247079',postedAt:at(120001),postedUntil:null,needs:'me',replied:false,reacted:false,related:[],url:'https://example.slack.com/archives/C0DEMO0001/p1796088188247079',...extra});
const withSlack=(record=slackRecord(),tasks=[])=>({...input(),tasks,slack:{source:{kind:'list',records:[record]},seen:new Map()}});
test('slack-unreportedは2分超、noteとworkingを無視しneed-externalなどの状態報告を使う',()=>{
 for(const elapsed of [119999,120000,120001])assert.equal(ofKind(withSlack(slackRecord({postedAt:at(elapsed)})),'slack-unreported').length,elapsed>120000?1:0);
 for(const state of ['note','working','need-external','need-user','done']){
  const r=report(state,120001,{text:'秘密 1796088188.247079'}),s=withSlack(slackRecord(),[task({reports:[r]})]);assert.equal(ofKind(s,'slack-unreported').length,['note','working'].includes(state)?1:0);
 }
 for(const token of ['1796088188.247079','1796088188247079',slackRecord().url])assert.deepEqual(ofKind(withSlack(slackRecord(),[task({reports:[report('need-external',1,{text:token})]})]),'slack-unreported'),[]);
});
test('slack-unreportedの2段目は全タスクの報告キーを照合し最新の報告から10分超で出す',()=>{
 for(const elapsed of [599999,600000,600001]){
  const r=report('need-external',elapsed,{text:'1796088188.247079'}),s=withSlack(slackRecord({postedAt:at(1200000)}),[task({reports:[r]})]);const rows=ofKind(s,'slack-unreported');assert.equal(rows.length,elapsed>600000?1:0);
  if(rows.length)assert.match(rows[0].message,/未確認/);
  s.extras.events.seen.set(`report:DEMO-101:${r.seq}:${r.at}`,1);assert.deepEqual(ofKind(s,'slack-unreported'),[]);
 }
 const r=report('need-external',600001,{text:'1796088188247079'}),s=withSlack(slackRecord({postedAt:at(1200000)}),[task({reports:[r]})]);s.tasks.push(task({id:'DEMO-102',reports:[{...r,at:at(1)}]}));assert.deepEqual(ofKind(s,'slack-unreported'),[]);
 s.tasks[1].reports[0].at=r.at;s.extras.events.seen.set(`report:DEMO-102:${r.seq}:${r.at}`,1);assert.deepEqual(ofKind(s,'slack-unreported'),[]);
 s.extras.events={ok:false,reason:'控えを読めません'};assert.deepEqual(ofKind(s,'slack-unreported'),[]);assert.equal(ofKind(s,'check-error').length,1);
 assert.notEqual(ofKind(withSlack(slackRecord()),'slack-unreported')[0].message,ofKind(withSlack(slackRecord({postedAt:at(1200000)}),[task({reports:[r]})]),'slack-unreported')[0].message);
});
test('Slackは全件のneeds・返信・反応・見た・最新投稿から24時間以内を対象にする',()=>{
 for(const extra of [{needs:'other'},{needs:'fyi'},{needs:null},{needs:'unknown'},{replied:true},{reacted:true},{postedAt:at(86400001)},{postedUntil:at(-1)}])assert.deepEqual(ofKind(withSlack(slackRecord(extra)),'slack-unreported'),[]);
 for(const extra of [{needs:'group'},{postedAt:at(86400000)},{postedAt:at(172800000),postedUntil:at(1)}])assert.equal(ofKind(withSlack(slackRecord(extra)),'slack-unreported').length,1);
 const s=withSlack();s.slack.seen.set(slackRecord().id,now.toISOString());assert.deepEqual(ofKind(s,'slack-unreported'),[]);
 s.slack.source={kind:'missing'};assert.deepEqual(ofKind(s,'slack-unreported'),[]);
 for(const related of [null,[]])assert.equal(ofKind(withSlack(slackRecord({related})),'slack-unreported').length,1);
 const many=withSlack();many.slack.source.records=Array.from({length:51},(_,i)=>slackRecord({id:`C0DEMO0001:1796088188.${String(i).padStart(6,'0')}`,related:null}));assert.equal(ofKind(many,'slack-unreported').length,51);
});
test('slack-unroutedは関係する在籍タスクごとに5分超で調べ、どの状態の報告・依頼・briefでも消える',()=>{
 const r=slackRecord({related:['DEMO-101','DEMO-102','removed'],postedAt:at(300001)}),a=task(),b=task({id:'DEMO-102'}),s=withSlack(r,[b,a]);s.ledger.value.rows.push({id:'DEMO-102'});
 assert.deepEqual(ofKind(s,'slack-unrouted').map(row=>row.id),['DEMO-101','DEMO-102']);
 for(const elapsed of [299999,300000,300001]){r.postedAt=at(elapsed);assert.equal(ofKind(s,'slack-unrouted').length,elapsed>300000?2:0);}
 for(const field of ['reportText','stateText','briefText']){a[field]='秘密 '+r.url;assert.deepEqual(ofKind(s,'slack-unrouted').map(row=>row.id),['DEMO-102']);a[field]='';}
 a.reports=[report('working',1,{text:'1796088188247079'})];assert.deepEqual(ofKind(s,'slack-unrouted').map(row=>row.id),['DEMO-102']);
 for(const related of [null,[]]){r.related=related;assert.deepEqual(ofKind(s,'slack-unrouted'),[]);}
 r.related=['DEMO-102'];s.slack.seen.set(r.id,now.toISOString());assert.deepEqual(ofKind(s,'slack-unrouted'),[]);assert.doesNotMatch(JSON.stringify(run(s)),/秘密/);
});
test('Slackの読み取り失敗は空の正常と区別し、読めた件の検査は残す',()=>{
 const s=withSlack();s.slack.source={kind:'error',reason:'読めません'};assert.equal(ofKind(s,'check-error').length,1);
 for(const extra of [{errors:[{}]},{fileProblems:[{}]}]){s.slack.source={kind:'list',records:[slackRecord()],...extra};assert.equal(ofKind(s,'check-error').length,1);assert.equal(ofKind(s,'slack-unreported').length,1);}
});

test('fix1-3: incomplete extras name missing fields without throwing',()=>{
 for(const name of ['watch','events','slackWatch','lastCheck','archive']){const s=input();delete s.extras[name];const rows=run(s);assert.ok(rows.some(row=>row.kind==='check-error'&&row.message.includes(name)));}
 for(const extras of [undefined,null,{}]){const rows=run({...input(),extras});assert.ok(rows.some(row=>row.kind==='check-error'&&['watch','events','slackWatch','lastCheck','archive'].every(name=>row.message.includes(name))));}
});
test('fix1-3: unexpected check exception retains its reason in row and error band',()=>{
 const e=extras();Object.defineProperty(e,'watch',{get(){throw Error('検査固有の原因\n次行');}});const b=buildBoard(sources(),now,{check:{extras:e}});assert.match(b.checks[0].message,/検査固有の原因 次行/);assert.ok(b.alerts.some(a=>a.level==='error'&&a.message.includes('検査固有の原因 次行')));
});

test('inbox-pending は ack-not-applied の直前に並ぶ',()=>{
 const s=input();
 s.cosRecords=[acked(900001)];
 s.extras.inbox={ok:true,unreadable:false,items:[{key:'jp',name:'20261201T010000Z-request.md',title:'確認',kind:'failed'}]};
 assert.deepEqual(kinds(s),[['inbox-pending','jp'],['ack-not-applied','cos']]);
});

test('wait-idleはPR判定ありで中止予定を除く10cの60分超だけ',()=>{
 const t=task({rule:'10c',currentReport:report('need-external',3600001),prUrls:[],cancel:false});
 const s=withTask(t);
 assert.deepEqual(run(s),[]);
 assert.deepEqual(run({...s,prFacts:null}),[]);
 s.prFacts=new Map();
 assert.deepEqual(kinds(s),[['wait-idle','DEMO-101']]);
 for(const patch of [{cancel:true},{rule:'11'},{rule:'10i'},{currentReport:report('need-external',3600000)},{currentReport:report('done',3600001)},{currentReport:null},{rule:'10i',currentReport:report('done',3600001)}]){
  assert.deepEqual(run({...s,tasks:[{...t,...patch}]}),[]);
 }
});

test('自分のopenを優先し、他人・merged・closedと未取得を区別する',()=>{
 const s=withTask(task({rule:'10c',currentReport:report('need-external',3660000),prUrls:['a','b']}));
 s.prFacts=new Map([['b',{state:'open',mine:true}]]);
 assert.deepEqual(run(s),[]);
 s.prFacts.set('b',{state:'merged',mine:true});
 assert.match(run(s)[0].message,/PR の状態を読めない/);
 for(const fact of [{state:'open',mine:false},{state:'merged',mine:true},{state:'closed',mine:true}]){
  s.prFacts.set('a',fact);
  assert.equal(run(s)[0].message,'依頼 1 の報告から 61 分、待つだけになっています。閉じる前の片付けがまだなら送り、済んでいれば残りを台帳に控えて閉じます');
 }
});

const lateUser = {request:2,state:'need-user',at:at(0)};
const reopenedMessage = '台帳は完了ですが、片付けの依頼のあとに依頼 4 が出ていて、片付けの done まで終わっていません。台帳を作業中に戻してください';
for (const [name, changes, message] of [
 ['追加依頼', {latestReport:null}, reopenedMessage],
 ['完了後の報告', {reopenedRequest:null}, '台帳は完了ですが、そのあとに依頼 2 の need-user の報告があります。台帳を作業中に戻してください'],
 ['両方あれば追加依頼だけ', {}, reopenedMessage],
 ['未完了', {done:false}, null],
 ['workspace なし', {workspacePresent:false}, null],
 ['workspace 不明', {workspacePresent:null}, null],
]) {
 test('done-reopened: '+name,()=>{
  const s=input();
  s.tasks=[task({done:true,reopenedRequest:4,ledgerUpdatedAt:at(120000),latestReport:lateUser,...changes})];
  const rows=run(s).filter(row=>row.kind==='done-reopened');
  assert.deepEqual(rows,message?[{kind:'done-reopened',id:'DEMO-101',message}]:[]);
 });
}

test('本文の無い待ち札はbuildBoardからslack-openの行Bに戻る',()=>{
 const s=sources(),e=extras(),{id,url}=slackRecord();
 s.cos={records:[{number:1,open:{openId:'one',request:null}}],asks:{kind:'list',files:[{name:'1.md',source:{kind:'missing'}}]}};
 s.slackFeed={kind:'list',records:[],errors:[],fileProblems:[]};
 e.slackTriage={ok:true,since:at(1),marks:new Map([[id,{kind:'ask',ask:1,openId:'one',url,at:at(1)}]])};
 const board=buildBoard(s,now,{check:{extras:e}});
 assert.equal(board.cosAsks.asks[0].state,'error');assert.match(board.checks.find(r=>r.kind==='slack-open'&&r.id===id)?.message??'',/cos\/ask\/1 が無い/);
});

function waiting(text,elapsed=7200000,leadPane='w1AV:p1'){
 const currentReport=report('need-external',elapsed,{text});
 return {...withTask(task({rule:'10c',currentReport,leadPane,prUrls:['a']})),prFacts:new Map([['a',{state:'closed',mine:true}]])};
}

test('猶予切れは60分未満でもPR情報があれば自分のopenを問わず出す',()=>{
 const s=waiting('次に見る: 2026-12-01 00:40',1800000);
 const expected=[{kind:'wait-idle',id:'DEMO-101',message:'依頼 1 の報告の「次に見る」（12-01 00:40）から 20 分、新しい報告がありません。予約が消えていないかを主担当に確かめます'}];
 delete s.prFacts;
 assert.deepEqual(checks.runChecks(s),[]);
 assert.deepEqual(checks.runChecks({...s,prFacts:new Map()}),expected);
 assert.deepEqual(checks.runChecks({...s,prFacts:new Map([['a',{state:'open',mine:true}]])}),expected);
});

test('印なしの文を保ち、無効な印は従来の条件で理由を添える',()=>{
 const message='依頼 1 の報告から 120 分、待つだけになっています。閉じる前の片付けがまだなら送り、済んでいれば残りを台帳に控えて閉じます';
 assert.equal(run(waiting('予約'))[0].message,message);
 const text='次に見る: 明日',s=waiting(text);
 assert.equal(run(s)[0].message,message+'（本文の「次に見る」は使っていません: 形が違います）');
 assert.deepEqual(run(waiting(text,3600000)),[]);
 s.prFacts.set('a',{state:'open',mine:true});
 assert.deepEqual(run(s),[]);
});

test('主担当のpaneが違うか不明なら印を使わない',()=>{
 for(const pane of ['w1AV:p2',null]){
  assert.match(run(waiting('次に見る: 2026-12-01 02:00',7200000,pane))[0].message,/報告した pane が今の主担当の pane と違います/);
 }
});

test('印が有効でもwait-overdueは出す',()=>{
 const s=waiting('Aさんの返事待ち https://example.slack.com/archives/C123/p1795900000000000 次に見る: 2026-12-01 02:00');
 assert.deepEqual(kinds(s),[['wait-overdue','DEMO-101']]);
});
