import test from 'node:test';
import assert from 'node:assert/strict';
const {cardView}=await import('../public/card-view.js').catch(()=>({}));
const task=(extra={})=>({kind:'task',id:'DEMO-101',title:'題',workspace:{id:'wD1',number:3},asks:[],panes:[],badges:[],...extra});
test('サマリーは要確認、問いの読取エラー、報告、次の一手の順で空白を畳む',()=>{
 const base=task({needsCheck:'確認\n  する',askError:'読めない',latestReport:{text:'報告\n https://example.test/a  b'},latestNote:{text:'メモ'},nextAction:'次'});
 assert.equal(cardView(base).summary,'要確認: 確認 する');
 base.needsCheck=null;assert.equal(cardView(base).summary,'要確認: 読めない');
 base.askError=null;assert.equal(cardView(base).summary,'報告 https://example.test/a b');
 base.latestReport=null;assert.equal(cardView(base).summary,'次');
 base.nextAction='';assert.equal(cardView(base).summary,'');
});
test('題と場所行はタスク、場所無し、台帳外、CoSを区別する',()=>{
 assert.equal(cardView(task()).location,'場所 3 · DEMO-101');
 assert.equal(cardView(task({workspace:null,title:''})).location,'DEMO-101');
 assert.equal(cardView(task({title:''})).title,'DEMO-101');
 assert.deepEqual([false,true].map(isCos=>cardView({kind:'unlisted',workspace:{id:'wD1',number:3,label:'セッション'},panes:[],isCos}).location),['場所 3','CoS']);
});
test('表示する札は入力のbadgesと診断の札だけ、問いは未回答だけにする',()=>{
 const view=cardView(task({badges:['片付け待ち','未送信の依頼あり'],diagnostics:['診断1','診断2'],asks:[{number:1,answered:true},{number:2,answered:false},{number:3,answered:false}]}));
 assert.deepEqual(view.badges,[{text:'片付け待ち'},{text:'未送信の依頼あり'},{text:'読めない行あり',title:'診断1\n診断2'}]);
 assert.deepEqual(view.asks.map(a=>a.number),[2,3]);assert.equal(cardView(task()).asks.length,0);
});
test('paneは1つなら隠し、2つ以上かblockedがあるときだけ全行を出す',()=>{
 const idle={status:'idle'},blocked={status:'blocked'};
 assert.deepEqual(cardView(task({panes:[idle]})).panes,[]);
 assert.deepEqual(cardView(task({panes:[idle,idle]})).panes,[idle,idle]);
 assert.deepEqual(cardView(task({panes:[blocked]})).panes,[blocked]);
});
