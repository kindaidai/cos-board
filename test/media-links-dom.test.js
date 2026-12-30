import {showBoard,row} from './asks-dom-helper.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DomNode,all,buttons} from './one-tap-helpers.js';
import {parseMarkdown,renderMarkdown} from '../public/markdown.js';
import {addCopyButtons} from '../public/reading.js';
import {addMediaLinks} from '../public/media-links.js';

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

test('地の文を保ち、開いている間と結果の表示中は再送しない',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const text='画像 ~/a.png と ~/a.png。',root=render(text);
  let result={ok:true};
  const open=async path=>{assert.equal(path,'~/a.png');return result;};
  assert.equal(addMediaLinks(root,document,{canOpen:true,open}),2);
  const [button,second]=buttons(root);
  assert.ok(second);
  assert.equal(button.parentNode.children.filter(n=>n.tagName==='SPAN').map(n=>n.textContent).join(''),text);
  assert.equal(button.title,'~/a.png');
  for(const [message,ms] of [['開きました',1500],['見つかりません',4000]]) {
    let stopped=false;
    const pending=button.listeners.click[0]({stopPropagation(){stopped=true;}});
    assert.ok(stopped && button.disabled);
    assert.equal(button.textContent,'開いています…');
    await pending;
    t.mock.timers.tick(ms-1);
    assert.equal(button.textContent,message);
    t.mock.timers.tick(1);
    assert.equal(button.textContent,'Finder で開く');
    assert.equal(button.disabled,false);
    result={ok:false,message:'見つかりません'};
  }
});

for(const [name,input] of [['フェンス','```sh\n~/a.png ~/a.png\n```'],['全文','## 全文\n~/a.png ~/a.png'],['インライン','`~/a.png ~/a.png`']])
  test(name+' のコピー対象を保ち、同一パスのボタンをまとめる',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const root=render(input),node=all(root).find(n=>['PRE','CODE'].includes(n.tagName));
    const before=node.textContent;
    assert.equal(addMediaLinks(root,document,{canOpen:true}),2);
    assert.deepEqual(buttons(root).map(b=>b.textContent),['Finder で開く: a.png']);
    addCopyButtons(root,document);
    assert.equal(node.textContent,before);
    let copied;
    navigator.clipboard={writeText:async value=>{copied=value;}}; t.after(()=>{delete navigator.clipboard;});
    buttons(root).find(n=>n.className==='copy-code').click();
    assert.equal(copied,before.trimEnd());
  });

test('remote は本文を変えず、重複と動画を除いて最初の12枚を表示',()=>{
  const root=render('~/0.png ~/a.mov '+Array.from({length:14},(_,i)=>'~/'+i+'.png').join(' '));
  const first=root.children[0],before=first.textContent;
  assert.equal(addMediaLinks(root,document,{canOpen:false}),16);
  assert.equal(first.textContent,before);
  assert.equal(buttons(root).length,0);
  const gallery=root.children.at(-1),images=all(gallery).filter(n=>n.tagName==='IMG');
  assert.equal(images.length,12);
  assert.equal(images[0].loading,'lazy');
  assert.equal(images[0].parentNode.target,'_blank');
  assert.equal(images[0].src,'/api/media?path=~%2F0.png');
  assert.equal(images[11].src,'/api/media?path=~%2F11.png');
  assert.equal(gallery.textContent,'ほか 2 件');
  images[0].listeners.error[0]();
  assert.match(gallery.textContent,/0.png（表示できません）/);
});

test('対象なしでは生成も書き換えもしない',()=>{
  const root=render('通常の文');
  for(const tag of ['button','a','small']) {
    const node=new Element(tag);
    node.textContent='~/a.png';
    root.append(node);
  }
  for(const node of all(root))Object.freeze(node);
  assert.equal(addMediaLinks(root,{createElement:assert.fail},{canOpen:true}),0);
});


test('一覧には出さず、ask 詳細から本文のパスを POST する',async t=>{
  const {nodes}=await showBoard(t,{turns:[{...row(1),label:'~/a.png'}]});
  assert.ok(!all(nodes.turns).some(n=>n.className==='media-open'));
  buttons(nodes.turns).find(n=>n.textContent==='全文').click();
  const button=buttons(nodes['detail-body']).find(n=>n.className==='media-open');
  assert.ok(button);
  t.mock.timers.enable({apis:['setTimeout']});
  const send=t.mock.method(globalThis,'fetch',async()=>({status:204}));
  await button.listeners.click[0]({stopPropagation(){}});
  assert.equal(button.textContent,'開きました');
  assert.deepEqual(send.mock.calls[0].arguments,['/api/media-open',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:'~/a.png'})
  }]);
});
