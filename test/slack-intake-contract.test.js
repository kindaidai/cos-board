import test from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../src/contract.js';
import {record,at} from './slack-fixture.js';

test('Slack の受け取りの契約と段階ごとの整合',()=>{
 const validate=contract.validateSlackIntake;
 assert.equal(typeof validate,'function');
 const route={task:'DEMO-101',title:null,archived:false,current:1,request:1,report:{state:'done',at,text:'完了'}};
 const item={...record({needs:'me'}),stage:'routed',stageAt:null,routes:[route],ask:null,reason:null};
 const counts={routed:1,replied:0,ask:0,'no-reply':0,seen:0,woken:0,unrecorded:0,received:0};
 const value={ok:true,counts,pending:0,oldestPendingAt:null,latest:item,items:[item],omitted:0,partial:false};
 assert.deepEqual(validate(value),[]);assert.deepEqual(validate({ok:false,reason:'失敗'}),[]);
 const long='あ'.repeat(201);
 for(const change of [{routes:[]},{stage:'seen'},{stage:'ask',routes:[]},{stage:'no-reply',routes:[]},{ask:{number:1,state:'waiting'}},{reason:'不要'},{stageAt:1},{needs:'other'},{url:'javascript:bad'},{summary:long},
  ...[{archived:true,current:null},{archived:true,report:null},{report:{...route.report,text:long}},{report:{...route.report,state:'unknown'}}].map(extra=>({routes:[{...route,...extra}]}))]){
  assert.ok(validate({...value,items:[{...item,...change}]}).length,JSON.stringify(change));
 }
 for(const extra of [{omitted:1},{counts:{}},{counts:{...counts,routed:2},items:[item,item]},{items:[null]},{partial:null}])assert.ok(validate({...value,...extra}).length);
 assert.deepEqual(validate({...value,items:[{...item,stage:'replied'}],counts:{...counts,routed:0,replied:1}}),[]);
});
