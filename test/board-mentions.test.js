import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBoard} from '../src/contract.js';
import {buildBoard} from '../src/judge/build-board.js';
import {boardMentionTexts} from '../src/judge/mention-texts.js';
import {question} from './answer-helpers.js';
import {now} from './stage7-helpers.js';

test('一覧を優先し、題・カードの要約・文字列以外を含めない',()=>{
  const board={turns:[{title:'<@U9>',summary:'要約',question:'問い',options:[null,'候補']}],
    cosAsks:{asks:[{question:'確認',choices:[{text:'選択'}],body:'本文'}]},
    columns:[{cards:[{summary:'<@U8>',asks:[{body:'カード'}]},{}]}],
    drafts:[{asks:[{body:'下書き'}]}]};
  assert.deepEqual([...boardMentionTexts(board)],['要約','問い','候補','確認','選択','本文','カード','下書き']);
});

function askWith(text){
  const source={kind:'text',text:question.replace('質問',text)};
  return {asks:{kind:'list',files:[{name:'1.md',source}]},records:[{number:1,error:null,
    open:{openId:'00000000-0000-4000-8000-000000000001',request:2,at:now.toISOString(),options:[]}}]};
}

test('101 種類の ID がある札でも名前の問い合わせは100件までに収める',()=>{
  const ids=Array.from({length:101},(_,i)=>'U'+i);
  const cos=askWith(ids.map(id=>'<@'+id+'>').join(' '));
  let received;
  const board=buildBoard({cos},now,{slackNames:ids=>{received=ids;return {};}});
  assert.deepEqual(validateBoard(board),[]);
  assert.deepEqual(received,ids.slice(0,100));
});

test('応答には掲載した ID の名前だけを付ける',()=>{
  const cos=askWith('<@U1>');
  let received;
  const board=buildBoard({cos},now,{slackNames:ids=>{received=ids;return {U1:'例 太郎'};}});
  assert.deepEqual(received,['U1']);
  assert.deepEqual(board.slackNames,{U1:'例 太郎'});
  assert.deepEqual(validateBoard(board),[]);
});

test('未設定・null・例外は名前を省き、例外の中身を出さない',t=>{
  const log=t.mock.method(console,'error',()=>{});
  for(const slackNames of [undefined,()=>null,()=>{throw Error('秘密');}]){
    assert.equal(Object.hasOwn(buildBoard({},now,{slackNames}),'slackNames'),false);
  }
  assert.equal(log.mock.callCount(),1);
  assert.doesNotMatch(String(log.mock.calls[0].arguments),/秘密/);
});

test('契約は ID、件数、コードポイント数、制御文字を検査する',()=>{
  const board=buildBoard({},now);
  const check=slackNames=>validateBoard({...board,slackNames});
  assert.deepEqual(check({W1:'😀'.repeat(80)}),[]);
  for(const bad of [null,[],{X1:'例'},{U1:''},{U1:'a\tb'},{U1:'a\u202eb'},{U1:'😀'.repeat(81)},
    Object.fromEntries(Array.from({length:101},(_,i)=>['U'+i,'例']))])assert.ok(check(bad).length);
});
