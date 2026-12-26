import test from 'node:test';
import assert from 'node:assert/strict';
import * as parser from '../src/parse/ask.js';
import {buildTurns} from '../src/judge/turns.js';
import {parseOptions} from '../src/io/options.js';
const a='https://github.com/o/infra/pull/610',b=a.replace('610','609'),c=b.replace('infra','other');
const body=(title,work)=>'# ask/1 [マージ] '+title+'\n- 種類: 作業\n## 作業\n'+work;
test('題の参照を owner と repo まで解決し作業と手順だけを集める',()=>{
  for(const [title,work,expected] of [
    ['infra#610・#609',a+'\n## 手順\n'+b+' '+b+'\n## 済んだあと\n'+c,[b,a]],
    ['infra#610・#609',a+' '+c,[]],['x/infra#610',a,[]],['infra#609',c,[]],
    ['#609',b+' '+c,[]],['#610 → 本番のリリース PR',a,[]],['#610','## 判断の材料\n'+a,[]],
    [a,'説明',[a]],['確認',Array.from({length:11},(_,i)=>a+i).join(' '),[]]
  ])assert.deepEqual(parser.mergeAskTargets(body(title,work)),expected,title);
});
test('全 PR の merged の控えだけを使い、利用枠停止後も保持する',async()=>{
  const {mergeAuto}=await import('../src/judge/merge-auto.js');
  const ask={form:'work',title:'[マージ] #610',body:body('#610',a+' '+b),canAnswer:true};
  const entries=new Map([[a,{status:{state:'merged'}}]]);
  const check=(patch={},statuses={entries,problem:'利用枠'},enabled=true)=>mergeAuto({...ask,...patch},statuses,enabled);
  for(const state of [undefined,'closed','open','merged']){
    entries.set(b,{status:{state},error:'取得失敗'});
    assert.equal(check().merged,state==='merged');
  }
  assert.equal(check().auto,true);
  assert.equal(check({},null).blocked.code,'github_off');
  assert.equal(check({canAnswer:false}).blocked.code,'not_answerable');
  assert.equal(check({paneOnly:true}).blocked.code,'pane_only');
  assert.equal(check({},undefined,false).blocked.reason,'設定で止めています');
  for(const cmd of ['~~~','```','! pwd','次に `! pwd`'])assert.equal(check({body:ask.body+'\n'+cmd}).blocked.code,'commands');
});
test('自動だけを起動引数で止められる',()=>{
  assert.equal(parseOptions(['--merge-auto','off']).mergeAuto,'off');
  assert.throws(()=>parseOptions(['--merge-auto','bad']));
});
test('タスクと CoS の札の両方で merge と batch を転記する',()=>{
  const ask={file:'1.md',number:1,title:'題',body:'文',merge:{auto:true},batch:{eligible:false}};
  const turns=buildTurns([{kind:'task',id:'task',asks:[ask],panes:[],nextAction:''}],new Date(),{cosAsks:{asks:[ask]}});
  assert.equal(turns.length,2);
  for(const turn of turns){assert.deepEqual(turn.merge,ask.merge);assert.deepEqual(turn.batch,ask.batch);}
});

test('公開時と同じく ask 番号を省いた題でも PR の参照を確認する',()=>{
  const text=body('infra#610',a).replace('# ask/1 ','# ');
  assert.deepEqual(parser.mergeAskTargets(text),[a]);
  assert.deepEqual(parser.mergeAskTargets(text.replace('infra#','other#')),[]);
});
