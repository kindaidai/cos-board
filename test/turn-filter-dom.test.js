import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setImmediate as tick} from 'node:timers/promises';
import {DomNode,all,buttons} from './one-tap-helpers.js';

const merge={key:'a',kind:'ask',category:'merge',summary:'[マージ] PR',title:'例',question:'',options:[]};
const work={...merge,key:'b',kind:'manual',category:'future',summary:'操作'};
const slack={...merge,key:'c',category:'slack',summary:'[Slack] 返信'};

async function board(t,turns){
  const nodes={},events={};
  class Element extends DomNode{
    focus(){document.activeElement=this;}
    contains(node){return all(this).includes(node);}
  }
  const doc=globalThis.document={
    hidden:true,activeElement:null,createElement:tag=>new Element(tag),
    getElementById:id=>nodes[id]??=new Element('div'),
    addEventListener:(type,fn)=>{events[type]=fn;},
    querySelectorAll:selector=>selector==='[data-focus-id]'?all(nodes.turns).filter(n=>n.dataset.focusId):[],
  };
  const win=globalThis.window={addEventListener(){},getSelection:()=>null};
  let current;
  t.mock.method(globalThis,'fetch',async url=>url==='/api/pair'?{status:204}:current===null?{status:401,json:async()=>({code:'pair_required'})}:
    {ok:true,json:async()=>({generatedAt:'2026-12-26T01:00:00Z',ledger:{ok:true},drafts:[],columns:[],alerts:[],turns:current})});
  t.after(()=>{doc.hidden=true;events.visibilitychange();delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js?'+encodeURIComponent(t.name));
  async function poll(rows){
    current=rows;doc.hidden=false;events.visibilitychange();await tick();
    doc.hidden=true;events.visibilitychange();
  }
  await poll(turns);
  const list=nodes.turns;
  const button=key=>buttons(list).find(b=>b.dataset.focusId==='turn-filter:'+key);
  const find=name=>all(list).find(n=>n.className===name);
  const select=value=>{
    win.getSelection=()=>value?{isCollapsed:false,anchorNode:list,toString:()=>'選択中'}:null;
    events.selectionchange();
  };
  return {poll,list,button,find,select,doc,nodes,events};
}

test('絞り込んでも総数を保ち、新着・選択状態・フォーカスを更新する',async t=>{
  const {poll,list,button,find,doc}=await board(t,[merge,work]);
  const group=find('turn-filter');
  assert.equal(group?.role,'group');
  assert.equal(group['aria-label'],'種類で絞り込む');
  assert.deepEqual(buttons(group).map(b=>b.textContent),['すべて 2','許可 0','マージ 1','Slack 返信 0','Email 0','判断 0','作業 1']);
  button('merge').focus();button('merge').click();
  assert.equal(button('merge')['aria-pressed'],'true');
  assert.equal(button('all')['aria-pressed'],'false');
  assert.equal(find('turn-row').dataset.category,'merge');
  assert.equal(find('turn-kind').textContent,'マージ');
  assert.equal(find('turn-summary').textContent,'PR');
  assert.equal(all(list).filter(n=>n.className==='turn-row').length,1);
  await poll([merge,work,slack]);
  assert.equal(doc.activeElement,button('merge'));
  assert.equal(doc.title,'(3) CoS ボード');
  assert.match(list.textContent,/あなたの番 3 件/);
  assert.equal(button('slack').textContent,'Slack 返信 1・新着 1');
  const note=find('turn-filter-note');
  assert.match(note.textContent,/「マージ」の 1 件だけ表示しています。ほか 2 件は隠れています.*新着 1/);
  assert.equal(note.role,undefined);assert.equal(note['aria-live'],undefined);
  button('permission').click();
  assert.match(list.textContent,/「許可」の札は、いまありません/);
  assert.doesNotMatch(list.textContent,/新着/);
  button('work').focus();button('work').click();
  assert.equal(find('turn-row').dataset.category,'work');
  await poll([]);
  assert.equal(doc.activeElement,all(list).find(n=>n.tagName==='H2'));
  assert.equal(doc.activeElement.tabIndex,-1);
});

test('選択中の [A] → [] → [A] でも解除し、未描画の札を既知にしない',async t=>{
  const {poll,button,select}=await board(t,[merge]);
  assert.ok(button('merge'));
  button('merge').click();
  select(true);
  await poll([merge,{...slack,category:'merge'}]);
  await poll([merge,slack]);
  select(false);
  assert.match(button('slack').textContent,/新着 1/);
  select(true);
  await poll([]);await poll([merge,slack]);
  assert.equal(button('merge')['aria-pressed'],'true');
  select(false);
  assert.equal(button('all')['aria-pressed'],'true');
});

test('選択中に隠れた札だけ消えて戻ると新着になる',async t=>{
  const {poll,button,select}=await board(t,[merge,work]);
  button('merge').click();
  select(true);
  await poll([merge]);await poll([merge,work]);
  select(false);
  assert.equal(button('work').textContent,'作業 1・新着 1');
});

test('読み上げ用の status は一覧の外に置く',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  const status=html.match(/<div id="turn-filter-status"[^>]*>/g);
  assert.equal(status?.length,1);
  assert.match(status[0],/role="status"/);
  assert.doesNotMatch(status[0],/\bhidden\b/);
  assert.doesNotMatch(html.match(/<section id="turns"[\s\S]*?<\/section>/)[0],/turn-filter-status/);
});

test('隠れた新着が増えたときだけ読み上げ、0 件と解除で空にする',async t=>{
  const {poll,button,doc}=await board(t,[merge]);
  const status=doc.getElementById('turn-filter-status');
  const writes=t.mock.setter(status,'textContent');
  button('merge').click();
  await poll([merge,slack]);
  assert.equal(status.textContent,'隠れている札に新着 1 件');
  await poll([merge,slack]);
  await poll([{...merge,title:'変更'},slack]);
  assert.equal(writes.mock.callCount(),1);
  await poll([merge,slack,work]);
  assert.equal(status.textContent,'隠れている札に新着 2 件');
  await poll([merge,slack]);
  assert.equal(writes.mock.callCount(),2);
  await poll([merge,slack,work]);
  assert.equal(writes.mock.callCount(),3);
  await poll([merge]);
  assert.equal(status.textContent,'');
  await poll([merge,work]);
  assert.equal(status.textContent,'隠れている札に新着 1 件');
  button('all').click();
  assert.equal(status.textContent,'');
});

test('ブラウザ登録をやり直すと絞り込みと読み上げを解除する',async t=>{
  const {poll,button,nodes,doc}=await board(t,[merge]);
  const status=doc.getElementById('turn-filter-status');
  assert.ok(button('work'));
  button('work').click();
  await poll([merge,slack]);
  assert.equal(status.textContent,'隠れている札に新着 1 件');
  await poll(null);
  assert.equal(status.textContent,'');
  assert.equal(nodes.turns.textContent,'');
  await nodes['pair-form'].listeners.submit[0]({preventDefault(){}});
  await poll([merge]);
  assert.equal(button('all')['aria-pressed'],'true');
  assert.equal(status.textContent,'');
});
