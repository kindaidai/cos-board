import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAsk} from '../src/parse/ask.js';
import {parseAskContract} from '../src/answer/ask-contract.js';
const body='# ask/1 相談\n## 問い\nどうする\n## 選択肢\n1. はい\n2. いいえ\n## 判断の材料\n- 依頼: 不明\n- 期限: 不明\n';
test('本文の依頼と期限は契約・表示のメタデータにしない',()=>{
 assert.equal(parseAsk(body).request,null);
 assert.deepEqual(parseAskContract(body).value,{title:'相談',question:'どうする',options:[{id:1,text:'はい',recommended:false},{id:2,text:'いいえ',recommended:false}],request:null,deadline:null,form:'question',paneOnly:false});
 const header=body.replace('## 問い','- 依頼: 7\n- 期限: 2026-12-01 09:00\n## 問い');
 assert.equal(parseAsk(header).request,7);
 assert.equal(parseAskContract(header).value.deadline,'2026-12-01T00:00:00.000Z');
 assert.equal(parseAsk(body.replace('不明','99')).request,null);
});
