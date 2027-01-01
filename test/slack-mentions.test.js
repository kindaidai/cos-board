import test from 'node:test';
import assert from 'node:assert/strict';
import {hasMention,mentionIds,splitMentions} from '../public/slack-mentions.js';

test('表記と原文を保ち種類と ID を分ける',()=>{
  const text='前<@W1|例 太郎><!subteam^S1|team-a> と <#G1|general>後';
  const parts=splitMentions(text);
  assert.equal(parts.map(p=>p.text).join(''),text);
  assert.deepEqual(parts.filter(p=>p.id).map(p=>[p.id,p.kind,p.reach]),[
    ['W1','user',true],['S1','group',true],['G1','channel',true]]);
  assert.equal(hasMention('<@U'+'1'.repeat(20)+'>'),true);
  for(const text of ['<@U'+'1'.repeat(21)+'>','<@U>','<@U1|a\nb>','<!here>']){
    assert.equal(hasMention(text),false);
    assert.deepEqual(splitMentions(text),[{text}]);
  }
});
test('原文の区間とリンク、改行を区別する',()=>{
  for(const [text,want] of [
    ['<@U000001> さん',true],['`<@U000001>`',false],['*<@U000001> さん*',false],
    ['**<@U000001>**',false],['a*b <@U000001> c',true],
    ['*https://example.test/a*b <@U000001>*',true],['https://example.test/a*b <@U000001> *c',true],
    ['*連絡 https://example.test <@U000001>*',false],['- <@U000001>: 確認',true],
    ['a `x` <@U000001> `y`',true],['*見出し\n<@U000001>*',true],['*<#C1>*',true]
  ]){
    const parts=splitMentions(text,{judge:true});
    assert.deepEqual(parts.filter(p=>p.id).map(p=>p.reach),[want],text);
    assert.equal(parts.map(p=>p.text).join(''),text);
  }
  const wrapped=splitMentions('*<!subteam^S1><#C1>*',{judge:true});
  assert.deepEqual(wrapped.filter(p=>p.id).map(p=>p.reach),[false,true]);
  assert.equal(splitMentions('*<@U1>*')[1].reach,true);
});
test('重複を飛ばし上限で読み止める',()=>{
  function* texts(){yield '<@U1><@U1>';yield '<#C1><@W1>';assert.fail();}
  assert.deepEqual(mentionIds(texts(),2),['U1','C1']);
  assert.deepEqual(mentionIds(texts(),0),[]);
});
