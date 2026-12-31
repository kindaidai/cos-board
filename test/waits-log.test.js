import test from 'node:test';
import assert from 'node:assert/strict';

import {makeAdd,foldLog} from '../src/waits/log.js';
const at='2026-01-01T00:00:00Z',id='w-00000001';
const add=fields=>makeAdd({kind:'manual',what:'確認',then:'進む',...fields},id,at);
const fold=(...events)=>foldLog(events.map(e=>JSON.stringify({v:1,at,id,...e})).join('\n'));
test('kind ごとの必須欄と既定の時機',()=>{
 for(const kind of ['pr','slack-reply','datetime'])assert.throws(()=>add({kind}));
 for(const what of ['', 'x'.repeat(201),'a\nb'])assert.throws(()=>add({what}));
 assert.equal(add().look,'2026-01-04T00:00:00.000Z');
 assert.equal(add({kind:'datetime',due:at}).look,at);
 assert.equal(add({kind:'pr',expect:'review',url:'https://github.com/acme/app/pull/1',since:'2025-12-31T00:00:00Z'}).look,'2026-01-03T00:00:00.000Z');
 assert.equal(add({kind:'slack-reply',url:'https://example.slack.com/archives/C1/p1700000000000100?thread_ts=1699999999.000000'}).since,'2023-11-14T22:13:20.000100Z');
});
test('先送りの上限を 7 日に縮めても過去の 14 日の先送りは有効',()=>{
 const until='2026-01-15T00:00:00Z';
 const text=[add(),{v:1,op:'snooze',at,id,until}].map(e=>JSON.stringify(e)).join('\n');
 const log=foldLog(text,{snoozeMaxMs:7*86400000});
 assert.deepEqual(log.errors,[]);
 assert.equal(log.waits.get(id).look,until);
});
test('未来でない先送り、終了、移し替え元の重複を検証する',()=>{
 const a=add({origin:'import',src:'a.tsv:1'});
 assert.deepEqual(fold(a,{op:'snooze',until:at},{...a,id:'w-00000002'},{op:'close',reason:'met'},{op:'assign',task:'task-a'}).errors,[2,3,5]);
});

test('別種の欄や内部状態を混ぜた add を拒否',()=>{
 assert.deepEqual(fold({...add(),closed:at}).errors,[1]);
 assert.throws(()=>add({url:'https://github.com/acme/app/pull/1'}));
});
