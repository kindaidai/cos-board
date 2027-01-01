import test from 'node:test';
import assert from 'node:assert/strict';
import {DomNode,all,buttons} from './one-tap-helpers.js';
import {parseMarkdown,renderMarkdown} from '../public/markdown.js';
import {addCopyButtons,copyText} from '../public/reading.js';
import {addMediaLinks} from '../public/media-links.js';

import {decorateMentions,refreshMentionNames} from '../public/slack-mentions.js';
import {showBoard,row} from './asks-dom-helper.js';

class Element extends DomNode {
  append(...nodes) {
    for(const node of nodes) {
      const siblings=node.parentNode?.children;
      if(siblings)siblings.splice(siblings.indexOf(node),1);
      node.parentNode=this;
      super.append(node);
    }
  }
  insertBefore(node,before) {
    node.parentNode=this;
    this.children.splice(this.children.indexOf(before),0,node);
  }
}
const document={createElement:tag=>new Element(tag)};
const render=text=>renderMarkdown(parseMarkdown(text),document);
const names={U000001:'例 太郎',C1:'general'};
const mentions=root=>all(root).filter(n=>n.className==='slack-mention');

test('全文のコピー内容、画像とコピーボタンを保つ',async()=>{
  async function read(names){
    const root=render('## 全文\n<@U000001> ~/a.png\n');
    const pre=all(root).find(n=>n.tagName==='PRE'),before=pre.textContent;
    decorateMentions(root,{names,document});
    assert.equal(mentions(pre).length,names?1:0);
    addMediaLinks(root,document,{canOpen:true});
    addCopyButtons(root,document);
    assert.equal(pre.textContent,before);
    let copied;
    await copyText(pre,{clipboard:{writeText:text=>{copied=text;}}});
    return [copied,buttons(root).map(b=>b.textContent)];
  }
  assert.deepEqual(await read(names),await read(undefined));
});

test('設定なしでは触らず、繰り返しても名前だけ更新する',()=>{
  const root=new Element('p'),text='[手順](https://example.test/help) <@U000001> <#C1> <!subteam^S1>';
  root.textContent=text;
  decorateMentions(root,{document});
  assert.equal(root.children.length,0);
  decorateMentions(root,{document,names});
  assert.equal(root.textContent,text);
  const [user,channel,group]=mentions(root);
  assert.deepEqual(mentions(root).map(n=>n.dataset.slackLabel),['@例 太郎','#general',undefined]);
  assert.equal(group.dataset.slackNote,'（名前は未確認）');
  decorateMentions(root,{document,names:{U000001:'例'}});
  assert.equal(mentions(root).length,3);
  assert.equal(user.dataset.slackLabel,'@例');
  assert.equal(channel.dataset.slackLabel,undefined);
  group.dataset.slackReach='no';
  refreshMentionNames(all(root),{});
  assert.equal(group.dataset.slackNote,'（名前は未確認・` や * の中: 届かないおそれ）');
  refreshMentionNames(all(root),null);
  assert.equal(group.dataset.slackNote,undefined);
  assert.equal(user.dataset.slackLabel,undefined);
});

test('地の文のインラインコードには名前だけを付ける',()=>{
  const root=render('宛先は `<@U000001>` です');
  decorateMentions(root,{document,names});
  const code=all(root).find(n=>n.tagName==='CODE');
  const [user]=mentions(code);
  assert.equal(user.dataset.slackLabel,'@例 太郎');
  assert.equal('slackReach' in user.dataset,false);
  assert.equal('slackNote' in user.dataset,false);
});

test('全文とコードの枠の中だけで警告し操作やリンクは除く',()=>{
  for(const [text,warn] of [['- <@U000001>: 確認してください',false],
    ['## 全文\n*<@U000001>*',true],['```\n`<@U000001>`\n```',true],
    ['```\n<@U000001>\n```',false]]){
    const root=render(text);
    for(const tag of ['button','a','small']){
      const child=new Element(tag);child.textContent='<@U000001>';root.append(child);
    }
    decorateMentions(root,{document,names});
    assert.deepEqual(mentions(root).map(n=>n.dataset.slackNote),[warn?'（` や * の中: 届かないおそれ）':undefined],text);
  }
});

test('一覧は設定に従い、開いた詳細には名前だけの更新が届く',async t=>{
  const question='[手順](https://example.test/help) <@U000001>';
  const {nodes,doc,poll,data}=await showBoard(t,{turns:[{...row(1),question,label:'<@W1>',options:['<#C1>'],summary:'<@U000001>'}]});
  const line=()=>all(nodes.turns).find(n=>n.className==='turn-question');
  const before=line().textContent;
  assert.equal(doc.querySelectorAll('.slack-mention').length,0);
  data.slackNames=names;
  await poll();
  assert.equal(line().textContent,before);
  assert.deepEqual(mentions(nodes.turns).map(n=>n.dataset.slackLabel),['@例 太郎','@例 太郎','#general']);
  buttons(nodes.turns).find(n=>n.textContent==='全文').click();
  const [detail]=mentions(nodes['detail-body']);
  assert.equal(detail.dataset.slackNote,'（名前は未確認）');
  data.slackNames={...names,W1:'例'};
  await poll();
  assert.equal(detail.dataset.slackLabel,'@例');
  await poll();
  assert.equal(mentions(nodes['detail-body'])[0],detail);
  assert.equal(detail.dataset.slackLabel,'@例');
});

test('一覧で題が要約の代わりになるときは、題に名前を付ける',async t=>{
  const text='<@U000001> に送る';
  const {nodes,data,poll}=await showBoard(t,{turns:[{...row(1),subject:text,summary:text}]});
  data.slackNames=names;
  await poll();
  const subject=all(nodes.turns).find(n=>n.className==='turn-subject');
  assert.equal(all(nodes.turns).some(n=>n.className==='turn-summary'),false);
  assert.equal(subject.textContent,text);
  assert.deepEqual(mentions(subject).map(n=>n.dataset.slackLabel),['@例 太郎']);
});

test('地の文の *<@U000001>* には名前だけを付ける',()=>{
  const root=render('宛先は *<@U000001>* です');
  decorateMentions(root,{document,names});
  const [user]=mentions(root);
  assert.equal(user.dataset.slackLabel,'@例 太郎');
  assert.equal(user.dataset.slackNote,undefined);
});

test('詳細の回答欄の選択肢ボタンに名前が付く',async t=>{
  const {nodes,data,poll}=await showBoard(t,{turns:[row(1)]});
  data.slackNames=names;
  data.cosAsks.asks[0].choices=[{id:1,text:'<@U000001> に頼む'}];
  await poll();
  buttons(nodes.turns).find(b=>b.textContent==='答える').click();
  const choice=buttons(nodes['answer-form']).find(b=>b.textContent.includes('<@U000001>'));
  assert.deepEqual(mentions(choice).map(n=>n.dataset.slackLabel),['@例 太郎']);
});
