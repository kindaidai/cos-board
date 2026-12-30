import test from 'node:test';
import assert from 'node:assert/strict';
import {at,record} from './slack-fixture.js';

const entry={...record(),stage:'received',routes:[]};
const intake={ok:true,pending:1,oldestPendingAt:at,latest:entry,items:[entry],counts:{routed:2,ask:0,seen:1},partial:true,omitted:2};
const now=Date.parse(at)+300000;
test('帯の文言、5分を超えたときだけ警告、非表示と読み取り失敗',async()=>{
 const {slackIntakeView:view,slackIntakeKey:key}=await import('../public/slack-intake-view.js');
 assert.equal(view(null,{now}),null);
 assert.match(view({ok:false,reason:'失敗'},{now}).error,/失敗/);
 const band=view(intake,{now});
 assert.match(band.heading,/Slack 本人宛て（24 時間）.*未処理 1 · 回した 2 · 見た 1/);
 assert.doesNotMatch(band.heading,/札/);
 assert.match(band.latest,/10:23.*山田 太郎.*#demo-ops.*受けた/);
 assert.match(band.partial,/片付け済みのタスクの一部を読めません/);
 assert.match(band.omitted,/2 件/);
 assert.equal(band.warning,null);
 assert.match(view(intake,{now:now+1}).warning,/いちばん古い件 5 分/);
 assert.equal(key(intake,{now}),key(intake,{now:now+1}));
});
test('回した依頼の報告、未報告、現在の依頼、片付け済みと段階の文',async()=>{
 const {slackIntakeView:view}=await import('../public/slack-intake-view.js');
 const route={task:'DEMO-101',title:'サンプル機能',request:3,current:3,report:{state:'done',at,text:'完了'}};
 const routes=[route,{...route,report:null},{...route,current:5},{...route,archived:true,report:null,current:null}];
 const {rows}=view({...intake,items:[{...entry,stage:'routed',routes},{...entry,stage:'no-reply',reason:'担当に渡した',url:'javascript:bad'},{...entry,stage:'ask',ask:{number:3,state:'withdrawn'}}]},{now});
 assert.equal(rows[0].routes[0],'→ DEMO-101 サンプル機能 · 依頼 3 · done 10:23「完了」');
 assert.match(rows[0].routes[1],/報告はまだありません/);
 assert.match(rows[0].routes[2],/いまは依頼 5/);
 assert.match(rows[0].routes[3],/片付け済み/);
 assert.equal(rows[1].url,null);assert.match(rows[1].stage,/返事不要（担当に渡した）/);
 assert.match(rows[2].stage,/札.*3.*取り下げ/);
});
