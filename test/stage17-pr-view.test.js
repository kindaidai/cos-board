import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prStageView,prSummary,detailReferences} from '../public/pr-view.js';
import {url,status} from './pr-fixture.js';
const base={url,read:'ok',checkedAt:'2026-12-01T00:00:00Z',readReason:null,github:status(),settled:true,stage:'mergeable',blockers:[]};
test('headlines and blockers reflect the supplied stage without deciding it again',()=>{
 for(const [stage,headline] of [['mergeable','マージできる'],['blocked','settle 済み・まだマージできない'],['review','レビュー待ち'],['settle','settle 待ち'],['merged','マージ済み'],['closed','閉じた（マージなし）']])assert.equal(prStageView({...base,stage}).headline,headline);
 assert.equal(prStageView(undefined),null);assert.equal(prStageView({...base,read:'off',settled:false}),null);
 const view=prStageView({...base,stage:'blocked',github:status({botThreads:2,humanThreads:3,copilot:'requested'}),blockers:['draft','conflict','conflict-unknown','ci-failure','ci-pending','bot-threads','threads-unknown']});
 for(const note of ['下書き','コンフリクトあり','コンフリクトを確認中','CI が失敗','CI 実行中','未解決の指摘 2 件','スレッドが多く数え切れない','Copilot 依頼中','人のスレッド 3 件（閉じない）'])assert.ok(view.notes.includes(note));
 assert.equal(view.steps.length,5);assert.ok(view.steps.some(s=>s.text==='settle 済み'));
});
test('stale and errors label previous values and remove emphasis',()=>{
 for(const read of ['stale','error']){const v=prStageView({...base,read,readReason:'タイムアウト'},{formatTime:()=> '09:00'});assert.equal(v.headline,'前回（09:00）: マージできる');assert.equal(v.tone,'muted');if(read==='error')assert.ok(v.notes.includes('GitHub を読めません（タイムアウト）'));}
 assert.equal(prStageView({...base,stage:'unknown',github:null,read:'loading'}).headline,'GitHub を読んでいます…');
 assert.equal(prStageView({...base,stage:'unknown',github:null,read:'error',readReason:'gh が見つかりません'}).headline,'GitHub を読めません（gh が見つかりません）');
});
test('summary counts current mergeable statuses only',()=>{
 const prs=[{url}, {url:url+'3'}];assert.equal(prSummary(prs,[base,{...base,url:url+'3',read:'error'}]),'PR 2 件 · マージできる 1 · 読めない 1');
 assert.equal(prSummary(prs,[{...base,read:'stale'}]),'PR 2 件');
});
test('detail references follow card, draft, CoS and permission targets with opening fallback',()=>{
 const card={id:'DEMO-1',ticket:{key:'new'},prs:[{url}]},turn={key:'pane:x',ticket:{key:'pane'},prs:[]},cos={key:'ask:cos:1.md',ticket:{key:'cos'},prs:[]},opened={ticket:{key:'old'},prs:[]};
 const board={drafts:[card],columns:[],turns:[turn,cos]};
 for(const mode of ['ask','prs'])assert.deepEqual(detailReferences(board,{mode,taskId:card.id},opened),{ticket:card.ticket,prs:card.prs});
 assert.equal(detailReferences(board,{mode:'ask',taskId:'cos',key:cos.key},opened).ticket.key,'cos');
 assert.equal(detailReferences(board,{mode:'permission',key:turn.key},opened).ticket.key,'pane');
 assert.deepEqual(detailReferences(board,{mode:'prs',taskId:'missing'},opened),opened);
 assert.deepEqual(detailReferences({drafts:[],columns:[{cards:[{id:'DEMO-2'}]}],turns:[]},{mode:'prs',taskId:'DEMO-2'},opened),{ticket:null,prs:[]});
});

test('問いと許可のモーダルでは PR の欄を畳み、PR 専用のモーダルでは開く',async()=>{
 const {prFold}=await import('../public/pr-view.js');
 assert.equal(prFold('ask',3),true);
 assert.equal(prFold('permission',1),true);
 assert.equal(prFold('ask',0),false);
 assert.equal(prFold('prs',3),false);
});
