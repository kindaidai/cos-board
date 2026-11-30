import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderPermission} from '../public/permission-view.js';
class Node {
 constructor(tag){this.tagName=tag;this.children=[];this._text='';this.listeners={};}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 set textContent(value){this._text=String(value);this.children=[];}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this._text='';this.children=[...nodes];}
 addEventListener(type,fn){this.listeners[type]=fn;}
}
const descendants=node=>[node,...node.children.flatMap(descendants)];
const permission={readable:true,tool:'Bash command',origin:'demo',description:['説明'],command:['  demo-build','<script>demo</script>'],notice:['注意'],question:'Do you want to proceed?',options:[{number:1,text:'Yes',kind:'once'},{number:2,text:'Yes, '+('long word '.repeat(40)),kind:'widen'},{number:3,text:'No',kind:'deny'}]};
function setup(){
 const container=new Node('div'),actions=new Node('div'),document={createElement:tag=>new Node(tag)};
 const turn={canFocus:true,workspace:{id:'wDEMO'},paneId:'wDEMO:p1'};
 const render=value=>renderPermission({container,actions,permission:value,fallback:'  未解析の原文\n  二行目',turn,onFocus(){},document});
 return {container,actions,render};
}
test('問いと3つの押せない選択肢は固定領域の移動ボタンより上にある',()=>{
 const {container,actions,render}=setup();render(permission);
 assert.ok(!container.textContent.includes(permission.question));
 for(const option of permission.options)assert.ok(!container.textContent.includes(option.text));
 assert.ok(container.textContent.includes('説明'));assert.ok(container.textContent.includes('注意'));
 const question=actions.children.find(node=>node.className==='permission-question');
 const options=actions.children.find(node=>node.className==='permission-options');
 const button=actions.children.find(node=>node.tagName==='button');
 assert.equal(question?.textContent,permission.question);
 assert.deepEqual(options?.children.map(node=>node.textContent),permission.options.map((o,i)=>`${o.number}. ${o.text}`+['今回だけ','許可を広げる','断る'][i]));
 assert.ok(actions.children.indexOf(question)<actions.children.indexOf(options));
 assert.ok(actions.children.indexOf(options)<actions.children.indexOf(button));
 assert.equal(descendants(options).filter(node=>['button','input','a'].includes(node.tagName)).length,0);
 assert.equal(options.children[1].className,'permission-option widen');
});
test('読めない・本文が無いときは原文と理由を残し固定領域はボタンだけ',()=>{
 const {container,actions,render}=setup();render(permission);
 for(const value of [{readable:false,reason:'上の部分が画面の外です',lines:['  <img src=x>','  原文']},null]){
  render(value);
  assert.equal(actions.children.length,1);assert.equal(actions.children[0].tagName,'button');
  assert.equal(actions.children[0].textContent,'この pane に移って答える ↗');
  assert.ok(container.children.find(node=>node.className==='permission-reason').textContent.length);
  assert.equal(container.children.find(node=>node.tagName==='pre').textContent,value?value.lines.join('\n'):'  未解析の原文\n  二行目');
 }
});
test('コピーは原文preと同じ右上配置用ラッパーにある',()=>{
 const {container,render}=setup();render(permission);
 const block=descendants(container).find(node=>node.className?.split(' ').includes('permission-command-block'));
 assert.ok(block.className.split(' ').includes('copy-block'));
 assert.deepEqual(block.children.map(node=>node.tagName),['pre','button']);
 assert.equal(block.children[0].textContent,permission.command.join('\n'));
 assert.equal(block.children[1].className,'copy-code');
});
test('固定領域は45dvhまで独立スクロールし、長い選択肢を折り返す',async()=>{
 const css=await readFile(new URL('../public/board.css',import.meta.url),'utf8');
 const rules=selector=>[...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].filter(([,selectors])=>selectors.split(',').some(s=>s.trim()===selector)).map(([,_,body])=>body).join(';');
 assert.match(rules('#permission-actions'),/max-height:\s*45dvh/);
 assert.match(rules('#permission-actions'),/overflow:\s*auto/);
 assert.match(rules('#permission-actions'),/min-height:\s*0/);
 assert.match(rules('.permission-option-text'),/overflow-wrap:\s*anywhere/);
 assert.match(rules('#detail .permission-command-block > .copy-code'),/position:\s*absolute/);
 assert.match(rules('#detail .permission-command-block > .copy-code'),/inset-block-start:\s*4px/);
 assert.match(rules('#detail .permission-command-block > .copy-code'),/inset-inline-end:\s*4px/);
});
test('読めない画面の不可視文字はコードポイントの文字に置き換える',()=>{
 const {container,render}=setup();
 render({readable:false,reason:'見えない文字',lines:['a\u202Eb\u200Bc','\t\u2028\u2029\u00AD\u{E0100}']});
 assert.equal(container.children.find(node=>node.tagName==='pre').textContent,'aU+202EbU+200Bc\nU+0009U+2028U+2029U+00ADU+E0100');
 render(null);
 assert.equal(container.children.find(node=>node.tagName==='pre').textContent,'  未解析の原文\n  二行目');
});
test('行数は画面の行数として示し、幅いっぱいの場合だけ注意を添える',()=>{
 const {container,render}=setup();
 for(const mayWrap of [false,true]){
  render({...permission,mayWrap});
  assert.ok(container.textContent.includes('画面の 2 行'));assert.ok(!container.textContent.includes('全 2 行'));
  assert.equal(container.textContent.includes('幅いっぱいの行は折り返しかもしれません'),mayWrap);
 }
});
