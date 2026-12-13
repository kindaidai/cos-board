import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { buildBoard } from '../src/judge/build-board.js';

const now=new Date('2026-11-30T01:00:00.000Z');
const text=text=>({kind:'text',text});
function sources({reportState='working',brief='',answerInState=false,answeredRequest=2}={}) {
  return {
    ledger:text('## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n| DEMO-201 | 作業中 | デモ | wD201 |\n'),
    cosState:{kind:'missing'},
    workspaces:{ok:true,stdout:JSON.stringify({result:{workspaces:[{workspace_id:'wD201',number:1,label:'デモ'}]}})},
    agents:{ok:true,stdout:JSON.stringify({result:{agents:[{workspace_id:'wD201',pane_id:'wD201:p1',agent:'claude',name:'DEMO-201',agent_status:'idle'}]}})},
    tasks:{'DEMO-201':{
      state:text('- 段階: 稼働\n- workspace: wD201\n- 主担当: 名前 DEMO-201 / pane wD201:p1 / セッションは lead\n## 依頼\n| 番号 | 中身 | 送達 |\n| --- | --- | --- |\n| 2 | 最初の作業 | 受領済み |\n| 3 | '+(answerInState ? 'ask/2 への答え: 見送り' : '次の作業')+' | 受領済み |\n'),
      lead:text('demo-session'),brief:text(brief),
      report:text(`1\t2026-11-30T00:55:00Z\t3\t${reportState}\twD201:p1\t作業の報告`),
      asks:{kind:'list',omitted:0,files:[2,3].map(number=>({name:number+'.md',source:text(`# ask/${number} 相談${number}\n- 依頼: ${number===2 ? answeredRequest : 2}\n## 問い\n質問${number}`)}))},
    }},
  };
}
const cardOf=board=>board.columns.flatMap(c=>c.cards).find(c=>c.id==='DEMO-201');

for (const reportState of ['working','done']) {
  for (const answerInState of [false,true]) test(`同じ依頼の一部に回答後は残りを待ちに数え、見送りで消える: ${reportState} / ${answerInState ? '依頼表' : 'brief'}`,()=>{
    const input=sources({reportState,answerInState,brief:answerInState ? '' : 'ask/2 への答え: 1'});
    const board=buildBoard(input,now),card=cardOf(board);
    assert.equal(card.asks.find(a=>a.number===2).answered,true);
    assert.equal(card.asks.find(a=>a.number===3).stale,false);
    assert.equal(card.rule,'11');
    assert.ok(board.columns.find(c=>c.key==='your-turn').cards.includes(card));
    assert.deepEqual(board.turns.map(t=>t.askFile),['3.md']);
    input.tasks['DEMO-201'].brief.text+='\nask/3 への答え: 見送り';
    const after=buildBoard(input,now);
    assert.ok(cardOf(after).asks.every(a=>a.answered));
    assert.equal(after.turns.length,0);assert.notEqual(cardOf(after).rule,'11');
  });
  test(`同じ依頼の回答がゼロなら古い問いのまま: ${reportState}`,()=>{
    for (const options of [{},{brief:'ask/2 への答え: 1',answeredRequest:1},{brief:'ask/2 への答え: 1',answeredRequest:null}]) {
      const board=buildBoard(sources({reportState,...options}),now),card=cardOf(board);
      assert.equal(card.asks.find(a=>a.number===3).stale,true);
      assert.equal(board.turns.length,0);assert.notEqual(card.rule,'11');
    }
  });
}

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.dataset={};this.classList={add(){},toggle(){}};this.listeners={};}
  append(...nodes) {this.children.push(...nodes);}
  replaceChildren(...nodes) {this.children=nodes;}
  addEventListener(type,fn) {this.listeners[type]=fn;}
  setAttribute() {}
  showModal() {this.open=true;}
}
const all=node=>[node,...node.children.flatMap(all)];
test('未着手の古い問いは補助欄に出し、一部回答後は残りをあなたの番に移す',async t=>{
  const nodes=Object.fromEntries(['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale'].map(id=>[id,new Element('div')]));
  const doc={hidden:false,addEventListener(){},createElement:tag=>new Element(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[]};
  const win={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},getSelection:()=>({isCollapsed:true})};
  const input=sources();let board=buildBoard(input,now);
  t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>board}));
  globalThis.document=doc;globalThis.window=win;
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js');for(let i=0;i<6;i++)await tick();
  const summary=()=>all(nodes.turns).find(n=>n.className==='stale-asks');
  assert.equal(summary().children[0].textContent,'古い問いの可能性 2 件（数えていません）: ');
  assert.deepEqual(all(summary()).filter(n=>n.tagName==='button').map(n=>n.textContent),['DEMO-201-2','DEMO-201-3']);
  assert.equal(all(nodes.turns).find(n=>n.tagName==='h2').textContent,'あなたの番 0 件');
  const refresh=async()=>{board=buildBoard(input,now);win.listeners.pageshow();for(let i=0;i<6;i++)await tick();};
  input.tasks['DEMO-201'].brief.text='ask/2 への答え: 1';await refresh();
  assert.equal(summary(),undefined);
  assert.equal(all(nodes.turns).find(n=>n.tagName==='h2').textContent,'あなたの番 1 件');
  const row=all(nodes.turns).find(n=>n.className==='turn-row');assert.ok(row);
  assert.ok(all(row).some(n=>n.textContent?.includes('DEMO-201-3')));
  input.tasks['DEMO-201'].brief.text+='\nask/3 への答え: 見送り';await refresh();
  assert.equal(summary(),undefined);
  assert.equal(all(nodes.turns).find(n=>n.tagName==='h2').textContent,'あなたの番 0 件');
});
