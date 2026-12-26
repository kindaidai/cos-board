import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick,setTimeout as delay} from 'node:timers/promises';
import {buttons,all} from './one-tap-helpers.js';
import {row,showBoard} from './asks-dom-helper.js';
const rows=[1,2].map(n=>({...row(n),batch:{eligible:true,choice:1,needsRead:n===2}}));
const button=(node,text)=>buttons(node).find(b=>b.textContent.includes(text));
const checks=node=>all(node).filter(n=>n.type==='checkbox');
test('6 選択・解除の描画後も同じ札のチェックにフォーカスが残る',async t=>{
  const {nodes,doc}=await showBoard(t,rows);
  checks(nodes.turns)[1].focus();
  for(const checked of [true,false]){
    const box=doc.activeElement;
    box.checked=checked;
    for(const handler of box.listeners.change)handler();
    assert.equal(doc.activeElement,checks(nodes.turns)[1]);
  }
});
function check(node){
  node.checked=true;
  for(const handler of node.listeners.change)handler();
}
test('30件まで選択し、openId・推奨・回答可否・権限が変われば外す',async()=>{
  const {selectBatch,reconcileBatch}=await import('../public/batch.js');
  const turns=Array.from({length:31},(_,i)=>({...rows[0],...row(i+1)}));
  const selected=selectBatch(new Map(),turns);
  assert.equal(selected.size,30);
  for(const patch of [{openId:'new'},{batch:{eligible:true,choice:2}},{canAnswer:false},{batch:{eligible:false}}])
    assert.equal(reconcileBatch(selected,[{...turns[0],...patch}],true).size,0);
  assert.equal(reconcileBatch(selected,turns,false).size,0);
});
test('一覧から選び全文・読了・400ms を確かめ、混在した結果を札ごとに出す',async t=>{
  const requests=[];
  const {nodes,poll}=await showBoard(t,[...rows,row(3)],(path,body)=>{
    requests.push({path,body});
    return {status:200,json:async()=>({results:[{taskId:'cos',ask:1,status:201,body:{}},{taskId:'cos',ask:2,status:409,body:{error:'問いが更新されました'}}]})};
  });
  const list=nodes.turns;
  assert.equal(checks(list).length,2);
  check(checks(list)[0]);
  await poll(rows);
  assert.equal(checks(list)[0].checked,true);
  button(list,'選べる札を選ぶ（30 件まで）').click();
  button(list,'選んだ 2 件').click();
  const dialog=nodes.batch;
  assert.ok(dialog.open);
  assert.match(dialog.textContent,/cos-1.*題1.*選択肢の全文（推奨）.*全文 cos-1/);
  assert.match(dialog.textContent,/全文 cos-2読んだ/);
  assert.match(dialog.textContent,/送ると 2 件の回答が記録され、取り消せません/);
  const send=button(dialog,'2 件を推奨どおり送る');
  assert.equal(send.disabled,true);
  await delay(420);
  assert.equal(send.disabled,true);
  check(checks(dialog)[0]);
  assert.equal(send.disabled,false);
  send.click();send.click();await tick();
  assert.deepEqual(requests,[{path:'/api/answer-batch',body:{items:[1,2].map(ask=>({taskId:'cos',ask,openId:'open',choice:1,read:ask===2}))}}]);
  assert.match(dialog.textContent,/cos-1.*記録しました.*cos-2.*問いが更新/);
  assert.ok(dialog.open);
});
test('確認中の差し替えと閲覧専用への変更を反映する',async t=>{
  const {nodes,poll}=await showBoard(t,rows);
  check(checks(nodes.turns)[0]);
  button(nodes.turns,'選んだ 1 件').click();
  assert.ok(button(nodes.batch,'推奨どおり送る').disabled);
  await poll([{...rows[0],openId:'new'}]);
  assert.match(nodes.batch.textContent,/選択を外しました/);
  assert.equal(checks(nodes.turns)[0].checked,false);
  await poll(rows,false);
  assert.equal(checks(nodes.turns).length,0);
});
test('読了不要でも400ms待ち、全件成功なら1秒後に閉じる',async t=>{
  const {nodes}=await showBoard(t,rows,()=>({status:200,json:async()=>({results:[{taskId:'cos',ask:1,status:201,body:{}}]})}));
  check(checks(nodes.turns)[0]);
  button(nodes.turns,'選んだ 1 件').click();
  const send=button(nodes.batch,'推奨どおり送る');
  assert.ok(send.disabled);
  await delay(420);
  assert.equal(send.disabled,false);
  send.click();await tick();
  assert.match(nodes.batch.textContent,/記録しました/);
  await delay(1050);
  assert.equal(nodes.batch.open,false);
});

test('再登録したら確認中の本文と選択を残さない',async t=>{
  const {nodes,poll}=await showBoard(t,rows);
  check(checks(nodes.turns)[1]);
  button(nodes.turns,'選んだ 1 件').click();
  check(checks(nodes.batch)[0]);
  await poll(null);
  assert.equal(nodes.batch.open,false);
  assert.equal(nodes.batch.textContent,'');
  await nodes['pair-form'].listeners.submit[0]({preventDefault(){}});
  await poll(rows);
  assert.equal(checks(nodes.turns)[1].checked,false);
});
