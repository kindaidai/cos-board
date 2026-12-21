import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readTicketConfig} from '../src/io/ticket-config.js';
import {buildBoard} from '../src/judge/build-board.js';
import {buildTurns} from '../src/judge/turns.js';
import {validateBoard} from '../src/contract.js';
import {readSources} from '../src/io/read-sources.js';
import {createHerdr} from '../src/io/herdr-cli.js';
import {fakeHerdr} from './helpers.js';
const base='https://github.com/example/demo-backend/pull/';
const pr={label:'demo-backend#5012',url:base+'5012'};
const parser=await import('../src/parse/pr.js').catch(()=>({}));

test('PR設定は正常なリポジトリだけ残し、不正値をまとめて内容なしの一行で通知する',async t=>{
 const root=await mkdtemp(join(tmpdir(),'pr-config-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const file=join(root,'config.json');
 const read=()=>readTicketConfig({env:{COS_BOARD_CONFIG:file},home:root});
 await writeFile(file,JSON.stringify({ticketBaseUrl:'https://tickets.example/',prRepos:{backend:base}}));
 assert.deepEqual((await read()).prRepos,{backend:base});assert.equal((await read()).prReason,null);
 const invalid=['http://github.com/example/repo/pull/','https://github.com.evil/example/repo/pull/','https://user@github.com/example/repo/pull/','https://github.com/example/repo/pull','https://github.com/example/repo/pull/?q=SECRET','https://github.com/example/repo/pull/#SECRET','javascript:SECRET','https://github.com:443/example/repo/pull/','https://github.com/example/../pull/',base+'\n',base+' '];
 await writeFile(file,JSON.stringify({prRepos:{backend:base,...Object.fromEntries(invalid.map((v,i)=>['bad'+i,v]))}}));
 const config=await read();assert.deepEqual(config.prRepos,{backend:base});assert.ok(config.prReason);assert.ok(!/[\r\n]|SECRET/.test(config.prReason));
 for(const prRepos of [null,[],42,'bad']){await writeFile(file,JSON.stringify({prRepos}));assert.deepEqual((await read()).prRepos,{});assert.ok((await read()).prReason);}
 await writeFile(file,'{}');assert.deepEqual((await read()).prRepos,{});assert.equal((await read()).prReason,null);
 assert.deepEqual((await readTicketConfig({env:{COS_BOARD_CONFIG:join(root,'missing')}})).prRepos,{});
});

test('台帳と本文のPRを正規化して重複を除き、台帳順から最大5件にする',()=>{
 assert.equal(typeof parser.prsFromSources,'function');
 const {prsFromSources}=parser;
 assert.deepEqual(prsFromSources(['backend#5012','unknown#1','backend#5012'],`[PR](${base}5012/#discussion) ${base}5013#discussion ${base}5014/`,{backend:base}),[pr,{label:'demo-backend#5013',url:base+'5013'},{label:'demo-backend#5014',url:base+'5014'}]);
 assert.deepEqual(prsFromSources([],base+'5012'),[pr]);
 assert.deepEqual(prsFromSources([],`PRはこちら：**${base}5012**、確認してください`),[pr]);
 assert.deepEqual(prsFromSources([],`変更は${base}5012。`),[pr]);
 assert.deepEqual(prsFromSources(['backend#5012'],[1,2,3,4,5,6].map(n=>base+n).join(' '),{backend:base}),[pr,...[1,2,3,4].map(n=>({label:'demo-backend#'+n,url:base+n}))]);
});

test('PR以外のホスト・スキーム・パスや不正な番号を抽出しない',()=>{
 assert.equal(typeof parser.prsFromSources,'function');
 const invalid=['https://evil.example/example/demo/pull/1','http://github.com/example/demo/pull/1','javascript:'+base+'1','https://evil.example/'+base+'1','https://github.com.evil/example/demo/pull/1','https://user@github.com/example/demo/pull/1',base+'0',base+'01','https://github.com/example/demo/issues/1','https://github.com/example/../pull/1'];
 for(const text of invalid)assert.deepEqual(parser.prsFromSources([],text),[],text);
 assert.deepEqual(parser.prsFromSources(['backend#0','backend#01','backend#2x','backend#3/path'],'',{backend:base}),[]);
 assert.deepEqual(parser.prsFromSources(['backend#1'],'',{backend:'javascript:alert(1)'}),[]);
});

async function boardFixture(options={}) {
 const sources=await readSources({cosRoot:new URL('./fixtures/cos-turns',import.meta.url).pathname,herdr:createHerdr({path:fakeHerdr})});
 sources.ledger.text=sources.ledger.text.replace('demo-project | | wT1','demo-project | backend#5012 | wT1');
 sources.tasks['TURN-1'].report.text=`1\t2026-11-27T15:25:00+0900\t1\tworking\twT1:p1\t${base}999\n2\t2026-11-27T15:26:00+0900\t1\tnote\twT1:p1\t${base}5013#discussion\n`;
 return buildBoard(sources,new Date('2026-11-30T00:00:00Z'),options);
}

test('個人のカードと全turnに台帳・最新報告・現在の状態報告のPRを渡し、設定なしでも本文を使う',async()=>{
 const board=await boardFixture({prRepos:{backend:base}});
 const card=board.columns.flatMap(c=>c.cards).find(c=>c.id==='TURN-1');
 assert.equal(card.area,'個人');
 const expected=[pr,{label:'demo-backend#5013',url:base+'5013'},{label:'demo-backend#999',url:base+'999'}];
 assert.deepEqual(card.prs,expected);
 const turns=board.turns.filter(t=>t.taskId==='TURN-1');assert.ok(turns.length);for(const turn of turns)assert.deepEqual(turn.prs,expected);
 assert.deepEqual(validateBoard(board),[]);
 const noConfig=await boardFixture();assert.deepEqual(noConfig.columns.flatMap(c=>c.cards).find(c=>c.id==='TURN-1').prs,expected.slice(1));
 const ask={number:1,file:'1.md',body:'# ask/1\n- 対象: TURN-1\n## 問い\n確認',title:'確認',question:'',options:[],since:null};
 assert.deepEqual(buildTurns([card],new Date(),{cosAsks:{asks:[ask]}}).find(t=>t.taskId==='cos').prs,expected);
});

test('契約はカードとturnのPRの形・安全性・重複・上限を検査する',async()=>{
 const board=await boardFixture();
 const card=board.columns.flatMap(c=>c.cards).find(c=>c.id==='TURN-1');
 const turn=board.turns.find(t=>t.taskId==='TURN-1');
 for(const target of [card,turn]){
  const before=target.prs;
  for(const value of [undefined,['backend#1'],[{label:'wrong#1',url:base+'1'}],[{label:'demo#1',url:'javascript:alert(1)'}],[{label:'demo-backend#1',url:base+'1#x'}],[pr,pr],Array.from({length:6},(_,i)=>({label:'demo-backend#'+(i+1),url:base+(i+1)}))]){
   target.prs=value;assert.ok(validateBoard(board).some(e=>e.includes('.prs')),JSON.stringify(value));
  }
  target.prs=before;
 }
 assert.deepEqual(validateBoard(board),[]);
});
