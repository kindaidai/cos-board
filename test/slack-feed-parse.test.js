import test from 'node:test';import assert from 'node:assert/strict';import {at,record,line} from './slack-fixture.js';
const mod=await import('../src/parse/slack-feed.js').catch(()=>null);
const parse=(...texts)=>{assert.ok(mod,'parseSlackFeed が必要');return mod.parseSlackFeed(texts.map((text,i)=>({name:`2026-12-0${i+1}.jsonl`,text})));};
const update=extra=>JSON.stringify({v:1,id:record().id,at,...extra});
test('Slack parses one record, ignores unknown fields and applies defaults only on creation',()=>{
 const first=JSON.parse(line({replied:true,count:6,unknown:'ignore'}));delete first.updatedAt;delete first.reacted;
 const result=parse(JSON.stringify(first)+'\n'+update({summary:'更新'})+'\n');assert.equal(result.value.length,1);assert.equal(result.value[0].replied,true);assert.equal(result.value[0].count,6);assert.equal(result.value[0].reacted,false);assert.equal(result.value[0].summary,'更新');assert.equal(result.value[0].unknown,undefined);assert.deepEqual(result.errors,[]);
});
test('Slack applies written order within and across files rather than sorting at',()=>{
 const first=line()+'\n'+update({at:'2026-12-01T00:00:00Z',summary:'先'})+'\n';assert.equal(parse(first).value[0].summary,'先');
 const result=parse(first,update({at:'2026-11-30T23:00:00Z',summary:'後'})+'\n');assert.equal(result.value[0].summary,'後');assert.equal(result.value[0].updatedAt,'2026-11-30T23:00:00Z');
});
test('Slack rejects invalid merged update atomically and later repairs clear prior errors',()=>{
 const bad=update({at:'2026-12-01T02:00:00Z',count:0,summary:'不正'});
 const before=parse(line({summary:'前'})+'\n'+bad+'\n');assert.equal(before.value[0].summary,'前');assert.equal(before.value[0].count,1);assert.equal(before.value[0].updatedAt,at);assert.equal(before.errors.length,1);
 const after=parse(line({summary:'前'})+'\n'+bad+'\n'+update({reacted:true})+'\n');assert.equal(after.value[0].reacted,true);assert.deepEqual(after.errors,[]);
});
test('Slack silently skips orphan partial updates but reports incomplete first records',()=>{
 assert.deepEqual(parse(update({replied:true})+'\n'),{value:[],errors:[]});const result=parse(update({to:'me'})+'\n');assert.equal(result.value.length,0);assert.equal(result.errors.length,1);
});
for(const [name,extra] of Object.entries({version:{v:2},id:{id:'../bad'},timestamp:{at:'2026-02-30T00:00:00Z'},posted:{postedAt:'2026-02-30T00:00:00Z'},until:{postedUntil:'2026-11-30T00:00:00Z'},count:{count:0},group:{to:'group'},unexpectedGroup:{group:'demo'},controls:{summary:'a\nb'},related:{related:['bad/id']},url:{url:'https://example.slack.com:443/a'},long:{summary:'😀'.repeat(1001)}}))test(`Slack rejects ${name} without exposing row text`,()=>{const result=parse(line(extra)+'\n');assert.equal(result.value.length,0);assert.equal(result.errors.length,1);assert.equal(result.errors[0].line,1);assert.ok(!result.errors[0].message.includes('本文'));});
test('Slack counts Unicode code points but limits UTF-8 bytes, ignores unfinished final line',()=>{
 assert.equal(parse(line({summary:'😀'.repeat(1000)})+'\n').value.length,1);assert.equal(parse(line({unknown:'😀'.repeat(2200)})+'\n').errors.length,1);assert.deepEqual(parse('\n{unfinished'),{value:[],errors:[]});assert.equal(parse('null\n[]\n{bad}\n').errors.length,3);
});

test('Slack needs defaults are null for legacy rows',()=>{
 const first=JSON.parse(line());delete first.needs;delete first.needsReason;const result=parse(JSON.stringify(first)+'\n');assert.deepEqual(result.errors,[]);assert.equal(result.value[0].needs,null);assert.equal(result.value[0].needsReason,null);
});
for(const needs of ['me','group','other','fyi','unknown',null])test(`Slack parses needs ${needs} and reason including external records`,()=>{
 const result=parse(line({needs,needsReason:'宛先から判定',external:true})+'\n');assert.deepEqual(result.errors,[]);assert.equal(result.value[0].needs,needs);assert.equal(result.value[0].needsReason,'宛先から判定');
});
test('Slack needs patches preserve omitted fields and allow explicit null',()=>{
 const initial=line({needs:'other',needsReason:'別の担当者宛て'})+'\n',changed=parse(initial+update({needs:'group'})+'\n'+update({summary:'更新'})+'\n');assert.equal(changed.value[0].needs,'group');assert.equal(changed.value[0].needsReason,'別の担当者宛て');
 const cleared=parse(initial+update({needs:null,needsReason:null})+'\n');assert.equal(cleared.value[0].needs,null);assert.equal(cleared.value[0].needsReason,null);
});
for(const [name,extra] of Object.entries({needsUnknown:{needs:'somebody'},needsType:{needs:1},reasonType:{needsReason:1},reasonLong:{needsReason:'😀'.repeat(201)},reasonControl:{needsReason:'理由\n本文'}}))test(`Slack rejects invalid needs fields ${name} atomically`,()=>{
 assert.equal(parse(line(extra)+'\n').value.length,0);const result=parse(line({needs:'me',needsReason:'あなた宛て'})+'\n'+update({at:'2026-12-01T02:00:00Z',summary:'変えない',...extra})+'\n');assert.equal(result.errors.length,1);assert.equal(result.value[0].needs,'me');assert.equal(result.value[0].needsReason,'あなた宛て');assert.equal(result.value[0].summary,null);assert.equal(result.value[0].updatedAt,at);
});
test('Slack needsReason accepts 200 Unicode code points',()=>{const result=parse(line({needsReason:'😀'.repeat(200)})+'\n');assert.deepEqual(result.errors,[]);assert.equal(result.value[0].needsReason,'😀'.repeat(200));});

test('Slack accepts external records with thread and summary',()=>{const result=parse(line({external:true,thread:'1796368434.998239',summary:'本文の要約'})+'\n');assert.deepEqual(result.errors,[]);assert.equal(result.value[0].summary,'本文の要約');});
