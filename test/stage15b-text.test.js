import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setup,question} from './answer-helpers.js';
import {cleanNote,openAsk,putAnswer} from '../src/answer/operations.js';
import {createAnswerController} from '../public/answer.js';
import {addCopyButtons} from '../public/reading.js';
const invisible=' \t\n　\u200b\u200c\u200d\u200e\u200f\u202a\u202e\u2060\u2066\u2069\ufeff\u00ad\u034f\ufe0f\u{e0100}';
test('空白・ゼロ幅・向き・Default_Ignorableだけの補足は空とみなす',()=>{
 for(const value of [invisible,...invisible])assert.equal(cleanNote(value),'',JSON.stringify(value));
 assert.equal(cleanNote(' 理由\u200bあり '),'理由\u200bあり');
});
for(const work of [false,true])test(`見えない文字だけでは${work?'できない理由':'自由記述回答'}を記録できない`,async t=>{
 const f=await setup(t);if(work)await writeFile(join(f.dir,'1.md'),'# ask/1 作業\n- 件: 作業の確認\n- 種類: 作業\n## 作業\n実行する\n');
 await openAsk(f.args);const result=await putAnswer({...f.args,choice:work?2:null,note:invisible});assert.equal(result.code,'invalid');
 assert.equal(result.reason,work?'できない理由を補足に書いてください':'選択肢または補足が必要です');
 assert.equal((await putAnswer({...f.args,choice:1,note:invisible})).answer.note,'');
});
for(const form of ['question','work'])test(`ブラウザも見えない文字だけの補足を送らない: ${form}`,async()=>{
 let time=0,calls=0;const controller=createAnswerController({form,clock:{now:()=>time,setTimeout:()=>1,clearTimeout(){}},send:async()=>{calls++;return {status:201,body:{}};}});time=400;
 await controller.submit(form==='work'?2:null,invisible);assert.equal(calls,0);assert.equal(controller.state.message,form==='work'?'理由を書いてから押してください':'選択肢を選ぶか、文章を入力してください');
 await controller.submit(form==='work'?2:null,invisible+'理由');assert.equal(calls,1);controller.dispose();
});
class Element {
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.textContent='';}
 append(...nodes){for(const node of nodes){if(node.parentNode)node.parentNode.children.splice(node.parentNode.children.indexOf(node),1);node.parentNode=this;this.children.push(node);}}
 insertBefore(node,before){node.parentNode=this;this.children.splice(this.children.indexOf(before),0,node);}
 addEventListener(){}
}
const doc={createElement:tag=>new Element(tag)},all=node=>[node,...node.children.flatMap(all)];
function copyCount(text,tag){const root=doc.createElement('div'),code=doc.createElement(tag);code.textContent=text;root.append(code);addCopyButtons(root,doc);return all(root).filter(n=>n.tagName==='BUTTON').length;}
test('不可視制御文字を含むコードにはコピーを付けない',()=>{
 const controls=[0x061c,0x2028,0x2029,...Array.from({length:32},(_,i)=>i).filter(n=>n!==9&&n!==10),...Array.from({length:33},(_,i)=>0x7f+i)];
 for(const point of controls)for(const tag of ['pre','code'])assert.equal(copyCount('git a'+String.fromCodePoint(point)+'b',tag),0,`${tag}: U+${point.toString(16)}`);
});
test('タブ・改行・末尾のCRLFはコピーを許可し、途中のCRLFと単独CRは禁止する',()=>{
 for(const tag of ['pre','code']){
  for(const value of ['git a\tb','git a\nb','git a\r\n','git a\r\n\r\n'])assert.equal(copyCount(value,tag),1,JSON.stringify(value));
  for(const value of ['git a\rb','git a\r\nb','git a\r'])assert.equal(copyCount(value,tag),0,JSON.stringify(value));
 }
});
