import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseAsk} from '../src/parse/ask.js';
import {parsePromptScreen} from '../src/parse/prompt-screen.js';
import {buildTurns} from '../src/judge/turns.js';
import {buildBoard} from '../src/judge/build-board.js';
import {validateAnswerRecord,ANSWER} from '../src/contract.js';
import {randomUUID} from 'node:crypto';
const helper=await import('../src/parse/first-characters.js').catch(()=>({}));
const edge=n=>'あ'.repeat(n-1)+'😀';
const check=(value,n)=>{assert.equal(value.isWellFormed(),true);assert.equal([...value].length,n);assert.ok(value.endsWith('😀'));};
const task=()=>({kind:'task',id:'DEMO-101',title:'例',nextAction:'',workspace:{id:'wD1',number:1},panes:[],asks:[]});
test('先頭N文字はcode pointで数え、短い入力を保ち、不正surrogateは置換する',()=>{
 assert.equal(typeof helper.firstCharacters,'function');
 for(const n of [1,120,200,300]){assert.equal(helper.firstCharacters(edge(n),n),edge(n));assert.equal(helper.firstCharacters(edge(n)+'終',n),edge(n));}
 assert.equal(helper.firstCharacters('短い😀',20),'短い😀');assert.equal(helper.firstCharacters('a\ud83db\udc00',10),'a�b�');assert.equal(helper.firstCharacters('😀',0),'');
});
test('問いの題・本文・選択肢の境目にある絵文字を分断しない',()=>{
 for(const extra of ['', '終']){
  const ask=parseAsk('# ask/1 '+edge(120)+extra+'\n## 問い\n'+edge(300)+extra+'\n## 選択肢\n- '+edge(120)+extra);
  check(ask.title,120);check(ask.question,300);check(ask.options[0],120);
 }
 const broken=parseAsk('# ask/1 a\ud83d\n## 問い\nb\udc00\n## 選択肢\n- c\ud83d');assert.equal(broken.title,'a�');assert.equal(broken.question,'b�');assert.equal(broken.options[0],'c�');
});
test('turnの4つの要約経路が絵文字を分断しない',()=>{
 for(const extra of ['', '終']){
  const text=edge(200)+extra,a=task();a.asks=[{file:'1.md',number:1,title:text,question:'',options:[],since:null}];
  const b={...task(),id:'DEMO-102',nextAction:'あなた: '+text};
  const c={...task(),id:'DEMO-103',panes:[{paneId:'wD1:p1',status:'blocked',prompt:{ok:true,question:text,options:[]}}]};
  const turns=buildTurns([a,b,c],new Date(),{cosAsks:{asks:[{file:'1.md',number:1,title:text,question:'',options:[],since:null}]}});
  assert.equal(turns.length,4);for(const turn of turns)check(turn.summary,200);
 }
});
test('画面の300文字の境目と壊れたsurrogateを扱う',()=>{
 for(const extra of ['', '終'])check(parsePromptScreen(edge(300)+extra).text,300);
 assert.equal(parsePromptScreen('a\ud83d').text,'a�');
});
test('buildBoardのJSONに切断したsurrogateを出さない',async()=>{
 const text=value=>({kind:'text',text:value});
 const fixture=name=>readFile(new URL('./fixtures/'+name,import.meta.url),'utf8');
 const source={ledger:text(await fixture('ledger.md')),cosState:text(await fixture('cos.state')),workspaces:{ok:true,stdout:await fixture('workspaces.json')},agents:{ok:true,stdout:await fixture('agents.json')},tasks:{}};
 source.tasks['DEMO-101']={state:text(await fixture('cos/tasks/DEMO-101/state.md')),report:text(await fixture('cos/tasks/DEMO-101/report.log')),lead:text('session\n'),brief:text(''),asks:{kind:'list',files:[{name:'1.md',source:text('# ask/1 '+edge(120)+'\n## 問い\n'+edge(300)+'\n## 選択肢\n- '+edge(120))}]}};
 const json=JSON.stringify(buildBoard(source,new Date('2026-11-27T07:00:00Z')));assert.doesNotMatch(json,/\\u[dD][89a-fA-F][0-9a-fA-F]{2}/);
});
test('記録の文字数上限はUTF-16ではなくcode pointで検証済み',()=>{
 const record={version:1,kind:'open',task:'DEMO-101',ask:1,openId:randomUUID(),session:null,at:'2026-11-30T00:00:00.000Z',askSha256:'a'.repeat(64),request:null,title:'😀'.repeat(ANSWER.limits.title),question:'😀'.repeat(ANSWER.limits.question),options:[{id:1,text:'😀'.repeat(ANSWER.limits.option),recommended:false},{id:2,text:'次',recommended:false}],deadline:null};
 assert.equal(validateAnswerRecord(record,'open'),true);assert.equal(validateAnswerRecord({...record,title:record.title+'😀'},'open'),false);
});
