import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAskContract} from '../src/answer/ask-contract.js';
import {mergeAskTargets} from '../src/parse/ask.js';
import {mergeAuto} from '../src/judge/merge-auto.js';
import {batchAnswer} from '../src/judge/batch.js';
import {buildCosAsks} from '../src/judge/cos-asks.js';
import {createPrWatch} from '../src/io/pr-watch.js';
import {createMergePoller} from '../src/server/merge-auto.js';
import {node,response} from './pr-fixture.js';
import {question} from './answer-helpers.js';

const url='https://github.com/o/r/pull/1';
const work='# ask/1 [マージ] r#1\n- 種類: 作業\n## 作業\n'+url;
function ask(body){
  const parsed=parseAskContract(body);
  assert.ok(parsed.ok,parsed.reason);
  return {...parsed.value,body,canAnswer:true,state:'waiting',number:1,openId:'open'};
}

for(const area of ['題','コード'])test('一括回答は'+area+'の下線で区切った本番名を除外し、英数字が隣接する語は残す',()=>{
  function check(name){
    const text=area==='題'?question.replace('選ぶ',name):question+'## 材料\n```sh\necho '+name+'\n```';
    const value=ask(text);
    return batchAnswer(value,value);
  }
  for(const name of ['app_production.users','PROD_DB_URL','production_backend','db_prd_1'])
    assert.equal(check(name).blocked,'production',name);
  for(const name of ['product','reproduction','prod2','2prd'])
    assert.equal(check(name).eligible,true,name);
});

function mergedWork(extra){
  return mergeAuto(ask(work+'\n'+extra),{entries:new Map([[url,{status:{state:'merged'}}]])});
}
test('最後のマージより後の番号付き手順を続きの行まで調べて自動回答を止める',()=>{
  for(const steps of [
    '1. #1 をマージ\n2. `bin/tf-apply production` を打つ',
    '1. マージ\n2. いつもの手順で本番にリリースする',
    '1. マージ\n2. 確認\n3. 本番への反映が終わったら済んだを押す',
    '1. マージ\n2. 次に\n   staging に出す',
    '1. マージ\n2. デプロイする',
    '1. マージ\n2. DEPLOY',
    '1. マージ\n2. tf-apply',
    '1. マージ\n2. PROD_DB_URL を確認',
  ]){
    const result=mergedWork('## 手順\n'+steps);
    assert.deepEqual(result.blocked,{code:'later_work',reason:'マージの後の作業が書かれています'},steps);
    assert.equal(result.auto,false);
  }
});
test('マージの段がないときも全ての番号付き手順を調べる',()=>{
  assert.equal(mergedWork('## 手順\n1. リリースする\n2. 完了').blocked?.code,'later_work');
});
test('最後のマージ以前・否定や待機・手順外・番号なしの文は後作業にしない',()=>{
  for(const extra of [
    '## 手順\n1. 開く\n2. Create a merge commit でマージする\n3. ボードで「済んだ」を押す',
    '## 手順\n1. マージ\n2. リリースはしない',
    '## 手順\n1. マージ\n2. 本番には出ない\n3. リリースを\n   待つ',
    '## 手順\n1. マージ\n2. 本番を確認\n3. 次の PR を\n   マージする',
    '1. 本番で確認\n## 手順\n1. マージ\n## 材料\n2. 本番に出す',
    '## 手順\n本番へリリースする',
    '## 手順\n1. マージ\n2. product と reproduction を確認',
  ])assert.equal(mergedWork(extra).auto,true,extra);
  assert.equal(mergedWork('## 手順\n1. マージ\n2. ! deploy prod').blocked.code,'commands');
});

test('1 取りこぼした PR が題・作業・手順のどこにあっても手動に戻す',()=>{
  for(const other of ['関連:'+url+'2','x='+url+'2/files','GITHUB.COM/o/r/pull/12','github.com/o/r/pull/12345678']){
    for(const text of [work+'\n'+other,work+'\n## 手順\n'+other,work.replace('r#1','r#1 '+other)])
      assert.deepEqual(mergeAskTargets(text),[],text);
    assert.deepEqual(mergeAskTargets(work+'\n## 材料\n'+other),[url]);
  }
});
test('1 題の URL のフラグメントを別の PR 番号として扱わない',()=>{
  assert.deepEqual(mergeAskTargets(work.replace('r#1',url+'/files?view=1#123')),[url]);
});
test('1 同じ PR の大小文字・末尾・重複を区別しない',()=>{
  assert.deepEqual(mergeAskTargets(work+'\n'+url.toUpperCase()+'/files\n'+url+'?a\n関連:'+url+'#diff'),[url]);
  assert.equal(mergeAskTargets(work+'\n'+url.replace('o/r','O/R')).length,1);
});

const blocks=['    deploy prod','\tdeploy prod','- ~~~sh\n  deploy prod\n  ~~~',
  '> 1. ```sh\n>    deploy prod','~~~\n~~~text\ndeploy prod\n~~~','    deploy\n    prod'];
const bangs=['1. ! deploy prod','- ! deploy prod','> ! deploy prod','> - ! deploy prod'];
for(const [name,samples] of [['2 コードブロック',blocks],['7 リスト・引用の ! 行',bangs]]){
  test(name+' がある作業は自動回答しない',()=>{
    for(const sample of samples)
      assert.equal(mergeAuto(ask(work+'\n\n'+sample),{entries:new Map()}).blocked?.code,'commands',sample);
  });
  test(name+' の本番操作は一括回答できない',()=>{
    for(const sample of samples){
      const value=ask(question+'## 材料\n\n'+sample);
      assert.equal(batchAnswer(value,value).blocked,'production',sample);
    }
  });
}
test('2 リストの続き・ネスト・インラインの語はコードにしない',()=>{
  for(const sample of ['- 項目\n\n    prod の説明','    - prod','    * prod','    1. prod','`release-gate`','説明\n    prod','- ~~~\n  test\n  ~~~\nprod']){
    const value=ask(question+'## 材料\n\n'+sample);
    assert.equal(batchAnswer(value,value).eligible,true,sample);
    if(!sample.includes('~~~'))assert.equal(mergeAuto(ask(work+'\n\n'+sample),{entries:new Map()}).auto,true,sample);
  }
});
for(const kind of ['タスク','CoS'])test('4 '+kind+' の題だけに送信・返信・投稿があっても読了を求める',()=>{
  for(const title of ['送信','顧客への返信','投稿']){
    const text=question.replace('選ぶ',title);
    const open={...parseAskContract(text).value,session:'s',askSha256:'hash'};
    const source={lead:{kind:'text',text:'s'},records:[{number:1,open}],asks:{kind:'list',files:[{name:'1.md',source:{kind:'text',text},sha256:'hash'}]}};
    const result=kind==='タスク'?batchAnswer(ask(text),open):buildCosAsks({source,enabled:true,cos:{pane:'p',session:'s'},herdr:{ok:true,agents:[{pane_id:'p',agent:'claude',name:'cos'}]}}).asks[0].batch;
    assert.ok(result.eligible&&result.needsRead,title);
  }
});
test('5 大文字を含む URL で取得済みの merged も有効',()=>{
  const mixed=url.replace('o/r','O/R');
  const status={state:'merged'};
  const result=mergeAuto(ask(work.replace(url,mixed)),{ghMissing:true,entries:new Map([[mixed,{status}]])});
  assert.ok(result.merged&&result.auto);
});
test('5 gh 不在でも merged は維持し、ブラウザなしの巡回で復旧する',async()=>{
  let time=0;
  const replies=[response([node({state:'MERGED'})]),{kind:'missing'},{kind:'timeout'},response()];
  const watch=createPrWatch({gh:async()=>replies.shift(),now:()=>time,log:()=>{}});
  const first=ask(work),second=ask(work.replace('r#1','r#12')+'2');
  const merge=value=>mergeAuto(value,watch.snapshot());
  watch.request([url]);await watch.idle();
  time=5000;watch.request([url+'2']);await watch.idle();
  assert.equal(merge(second).blocked?.code,'github_off');
  assert.ok(merge(first).auto&&merge(first).merged);
  const board=async()=>({columns:[{cards:[{kind:'task',id:'a',asks:[{...second,merge:merge(second)}]}]}]});
  const poller=createMergePoller({answers:{enabled:true},board,onMergeTargets:watch.request,now:()=>time,log:assert.fail},15000);
  try{
    time=35000;await poller.tick();await watch.idle();
    assert.equal(watch.snapshot().problem,'タイムアウト');
    assert.equal(merge(second).auto,true);
    time=95000;await poller.tick();await watch.idle();
    assert.equal(watch.snapshot().entries.get(url+'2').status.state,'open');
  }finally{poller.stop();}
});
