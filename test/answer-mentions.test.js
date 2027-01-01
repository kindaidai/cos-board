import test from 'node:test';
import assert from 'node:assert/strict';
import {all,document,DomNode} from './one-tap-helpers.js';
import {mountAnswerForm} from '../public/answer-form.js';
import {decorateMentions} from '../public/slack-mentions.js';

test('選択中の再描画と幅の切り替えでラベルを更新する',t=>{
  globalThis.document=document;
  t.after(()=>{delete globalThis.document;});
  const container=new DomNode('form'),ask={question:'<@U1>',choices:[{id:1,text:'<@U1> 宛て'}]};
  let names={U1:'例'};
  const form=mountAnswerForm({container,ask,compact:true,decorate:node=>decorateMentions(node,{document,names})});
  t.after(()=>form.destroy());
  const find=name=>all(container).find(n=>n.className===name);
  const label=node=>all(node).find(n=>n.dataset.slackId)?.dataset.slackLabel;
  const choice=find('answer-choice');
  assert.equal(choice.textContent,'1. <@U1> 宛て');
  assert.equal(label(choice),'@例');
  choice.click();
  assert.equal(label(find('answer-selection')),'@例');
  form.setCompact(false);
  names={U1:'例 太郎'};
  form.setCompact(true);
  assert.equal(label(find('answer-question')),'@例 太郎');
});
