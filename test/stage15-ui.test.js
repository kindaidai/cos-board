import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMarkdown,renderMarkdown} from '../public/markdown.js';
import {copyText,addCopyButtons} from '../public/reading.js';
import {questionBody} from '../public/question-body.js';
import {turnView,askDetailTarget} from '../public/turn-view.js';
import {mountAnswerForm} from '../public/answer-form.js';
import {setImmediate as tick} from 'node:timers/promises';
class Node {
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.listeners={};this.dataset={};this.classList={toggle(){}};this._text='';this.value='';}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}set textContent(v){this._text=v;this.children=[];}
 append(...nodes){for(const n of nodes){if(n.parentNode)n.parentNode.children.splice(n.parentNode.children.indexOf(n),1);n.parentNode=this;this.children.push(n);}}
 replaceChildren(...n){this.children=[];this._text='';this.append(...n);}insertBefore(n,b){n.parentNode=this;this.children.splice(this.children.indexOf(b),0,n);}
 setAttribute(k,v){this[k]=v;}addEventListener(k,v){this.listeners[k]=v;}removeEventListener(){}focus(){}click(){this.listeners.click?.({stopPropagation(){}});}
}
const doc={createElement:tag=>new Node(tag)},all=n=>[n,...n.children.flatMap(all)];
test('コードで切れた番号つきリストを原文の番号から描く',()=>{
 const root=renderMarkdown(parseMarkdown('3. 確認\n\n```sh\ngit status\n```\n\n4. 実行\n5. 報告\n\n- 別\n  7. 子\n'),doc);
 assert.deepEqual(all(root).filter(n=>n.tagName==='OL').map(n=>n.start),[3,4,7]);
});
test('見出しの種類と本人は本文から除き、本文の同じ行は残す',()=>{
 const {body}=questionBody('# ask/1 確認\n- 種類: 作業\n- 本人: pane\n## 作業\n- 本人: 本文\n',false);
 assert.equal(body,'## 作業\n- 本人: 本文\n');
});
test('コピーはCRLFを含む末尾の改行だけを落とす',async()=>{
 let copied;await copyText({textContent:'  git status \r\n\r\n'},{clipboard:{writeText:async s=>{copied=s;}}});assert.equal(copied,'  git status ');
});
for(const point of [...Array.from({length:5},(_,i)=>0x200b+i),0x2060,0xfeff,...Array.from({length:5},(_,i)=>0x202a+i),...Array.from({length:4},(_,i)=>0x2066+i)])test(`不可視文字U+${point.toString(16)}を含むコードはコピーを付けない`,()=>{
 for(const fenced of [false,true]){
 const root=doc.createElement('div'),code=doc.createElement('code');code.textContent='git '+String.fromCodePoint(point)+'status';
 if(fenced){const pre=doc.createElement('pre');pre.append(code);root.append(pre);}else root.append(code);
 addCopyButtons(root,doc);assert.equal(all(root).filter(n=>n.tagName==='BUTTON').length,0);
 }
});
test('通常のコードにはコピーを付ける',()=>{const root=renderMarkdown(parseMarkdown('```\ngit status\n```'),doc);addCopyButtons(root,doc);assert.equal(all(root).filter(n=>n.tagName==='BUTTON').length,1);});
test('作業名・手順ボタン・主担当paneの移動先を返す',()=>{
 const turn={kind:'ask',form:'work',canAnswer:false,askFile:'1.md',canFocus:true,workspace:{id:'wD1',number:1},leadPaneId:'wD1:p1'};
 const view=turnView(turn,Date.now());assert.equal(view.kindLabel,'あなたの作業');assert.equal(view.detailLabel,'手順');assert.deepEqual(view.focusTarget,{workspaceId:'wD1',paneId:'wD1:p1'});
 const target=askDetailTarget({id:'DEMO-101',workspace:turn.workspace,canFocus:true,panes:[{role:'lead',paneId:'wD1:p1'}]},{file:'1.md',number:1,form:'work',paneOnly:true});assert.equal(target.form,'work');assert.equal(target.paneOnly,true);assert.equal(target.leadPaneId,'wD1:p1');assert.deepEqual(target.workspace,turn.workspace);
});
test('作業フォームは補足が開き、できない理由を検査し済んだを一度送る',async t=>{
 const oldDocument=globalThis.document;globalThis.document=doc;t.after(()=>{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;});let time=0;const timers=[],sent=[];
 const clock={now:()=>time,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout(){}};
 const root=doc.createElement('div'),form=mountAnswerForm({container:root,ask:{form:'work',choices:[{id:1,text:'済んだ'},{id:2,text:'できない'}]},send:async value=>{sent.push(value);return {status:201,body:{}};},clock});
 t.after(()=>form.destroy());assert.ok(!root.textContent.includes('文章で答える'));assert.ok(!root.textContent.includes('この答えを送る'));assert.ok(root.textContent.includes('補足（できないときは理由。2000 字まで）'));
 assert.ok(all(root).some(n=>n.tagName==='TEXTAREA'));assert.ok(all(root).filter(n=>n.tagName==='DETAILS').every(n=>n.open));
 time=400;timers.find(t=>t.ms===400).fn();all(root).find(n=>n.textContent==='2. できない').click();await tick();assert.equal(sent.length,0);assert.ok(root.textContent.includes('理由を書いてから押してください'));
 all(root).find(n=>n.textContent==='1. 済んだ').click();all(root).find(n=>n.textContent==='1. 済んだ').click();await tick();assert.deepEqual(sent,[{choice:1,note:''}]);
});

test('許可の確認もコピー時には末尾改行だけを除く',async t=>{
 const {renderPermission}=await import('../public/permission-view.js');
 let copied;const navigator={clipboard:{writeText:async text=>{copied=text;}}};
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');Object.defineProperty(globalThis,'navigator',{value:navigator,configurable:true});
 t.after(()=>{if(descriptor)Object.defineProperty(globalThis,'navigator',descriptor);else delete globalThis.navigator;});
 t.mock.method(globalThis,'setTimeout',()=>1);
 const container=doc.createElement('div'),actions=doc.createElement('div');
 renderPermission({container,actions,permission:{readable:true,tool:'Bash command',description:[],command:['  git status',''],notice:[],question:'Proceed?',options:[]},turn:{canFocus:true,workspace:{id:'wD1'},paneId:'wD1:p1'},onFocus(){},document:doc});
 assert.equal(all(container).find(n=>n.tagName==='PRE').textContent,'  git status\n');
 all(container).find(n=>n.className==='copy-code').click();await tick();assert.equal(copied,'  git status');
});
test('一覧では、作業の「済んだ・できない」を選択肢として並べない',async()=>{
  const {questionView}=await import('../public/turn-view.js');
  assert.deepEqual(questionView({question:'作業',options:['済んだ','できない'],form:'work'}).options,[]);
  assert.equal(questionView({question:'問い',options:['1. はい','2. いいえ'],form:'question'}).options.length,2);
});
