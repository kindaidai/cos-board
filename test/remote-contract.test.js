import test from 'node:test';import assert from 'node:assert/strict';import {COLUMNS,validateBoard} from '../src/contract.js';
test('応答の権限と settings.via を検査し、キャッシュ用 Board はそのまま検査する',()=>{
  const board={generatedAt:'2026-12-01T00:00:00.000Z',refreshSeconds:1,ledger:{ok:true,lastSync:null,limit:8,activeCount:0},herdr:{ok:true},cosAsks:{asks:[],error:null,needsCheck:null,waiter:{alive:false}},turns:[],cos:null,alerts:[],drafts:[],columns:COLUMNS.map(([key,title])=>({key,title,available:true,cards:[]}))};
  assert.deepEqual(validateBoard(board),[]);const response={...board,settings:{answers:'on',notify:'none',notifyPermission:'off',via:'remote'},canWrite:true,canPaneSend:false,canOperateMac:false};assert.deepEqual(validateBoard(response),[]);
  for(const patch of [{settings:{...response.settings,via:'proxy'}},{canWrite:'yes'},{canPaneSend:null},{canOperateMac:1}])assert.ok(validateBoard({...response,...patch}).length>0,JSON.stringify(patch));
  for(const field of ['canWrite','canPaneSend','canOperateMac']){const invalid={...response};delete invalid[field];assert.ok(validateBoard(invalid).length>0,field);}
});
