import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {DomNode,buttons,all} from './one-tap-helpers.js';

for(const mode of ['missing','stale','remote','off'])test(`開き直すボタン: ${mode} の表示と送信・再描画・結果`,async t=>{
  const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-title','detail-subtitle','detail-body','detail-stale'];
  const nodes=Object.fromEntries(ids.map(id=>[id,new DomNode('div')])),events={};
  globalThis.document={hidden:false,addEventListener(){},createElement:tag=>new DomNode(tag),getElementById:id=>nodes[id],querySelectorAll:()=>[]};
  globalThis.window={location:{hostname:mode==='remote'?'board.example.ts.net':'127.0.0.1'},sessionStorage:{getItem:()=>mode==='stale'?'a'.repeat(64):null},addEventListener:(key,fn)=>events[key]=fn,getSelection:()=>({isCollapsed:true})};
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
  const board={generatedAt:new Date().toISOString(),ledger:{ok:true},alerts:[],drafts:[],columns:[],turns:[],settings:{answers:mode==='off'?'off':'on'},canWrite:false};
  const calls=[];let finish;
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    if(path==='/api/reopen'){calls.push(options);return new Promise(resolve=>{finish=resolve;});}
    return {ok:true,status:200,json:async()=>board};
  });
  const settle=async()=>{for(let i=0;i<8;i++)await tick();};
  await import(`../public/board.js?reopen-${mode}`);await settle();
  const button=()=>buttons(nodes.turns).find(b=>b.textContent==='開き直す');
  if(mode==='remote'||mode==='off'){assert.equal(button(),undefined);return;}
  assert.ok(button());assert.ok(button().title.includes('bin/cos-board-up --open'));
  button().click();assert.equal(button().disabled,true);
  events.pageshow();await settle();assert.equal(button().disabled,true);
  button().click();assert.equal(calls.length,1);assert.equal(calls[0].method,'POST');assert.equal(calls[0].body,'{}');assert.deepEqual(calls[0].headers,{'Content-Type':'application/json'});
  finish({ok:true,status:202,json:async()=>({ok:true})});await settle();
  assert.match(nodes.turns.textContent,/新しいタブで開きました/);events.pageshow();await settle();assert.match(nodes.turns.textContent,/このタブは閉じてかまいません/);
  button().click();finish({ok:false,status:429,json:async()=>({error:'5秒待ってください'})});await settle();
  assert.match(nodes.turns.textContent,/5秒待ってください/);assert.equal(button().disabled,false);
  button().click();finish(Promise.reject(new Error('network')));await settle();assert.match(nodes.turns.textContent,/ブラウザを開けませんでした/);
  assert.ok(all(nodes.turns).some(n=>n.role==='status'));
});
