import test from 'node:test';
import assert from 'node:assert/strict';
import {relayRequest} from '../src/judge/relay-text.js';
import {requestSections} from '../src/parse/brief.js';

const ids=["demo-shop","demo-pay-b","demo-docs","demo-101-b","demo-list","demo-shop-check"];
for(const [text,state,want] of [
 ["demo-shop への相談を CoS から渡してほしい: 案と試算。中身は ~/develop/.cos/tasks/self-task/work/request.md",'note',{"hints":["demo-shop"]}],
 ["demo-shop へ渡してほしい: 依頼書に追記した。demo-pay-b にも知らせてほしい",'note',{"hints":["demo-shop","demo-pay-b"]}],
 ["CoS へ: demo-docs に知らせてほしい。最初の分はこちらで引き取る",'note',{"hints":["demo-docs"]}],
 ["CoS へ: 台帳でこのタスクが「完了」になっているので、進行中に戻してほしい",'note',{"hints":[]}],
 ["A の件は demo-pay-b、B の件は demo-101-b から、見込みを確かめてほしい",'note',{"hints":["demo-pay-b","demo-101-b"]}],
 ["手順書の件は別セッションを立ててほしい。渡す引き継ぎ書は handoff.md",'note',{"hints":[]}],
 ["画面は隣の担当が実装中。許可の確認が出たら中継をお願いします",'note',{"hints":[]}],
 ["CoS から demo-pay-b へ回してください: 見本のカードが残っています",'note',{"hints":["demo-pay-b"]}],
 ["ask/4 は待ち受けを止めたので、答えは CoS が拾ってほしい",'note',{"hints":[]}],
 ["pane が許可の確認で止まっている。CoS 側で見てほしい",'note',{"hints":[]}],
 ["ask/2.md: この文面でよいか。CoS へ: 実装は範囲外なので、依頼 2 として送ってほしい",'need-user',{"hints":[]}],
 ["demo-shop に変えてほしい値は無し。表示順は今のまま",'note',null],
 ["ask/8.md: いつにするか。日時は CoS への返事で書いてほしい",'need-user',null],
 ["ask/8.md の答えを受領。CoS への返事で日時を書いてほしい（届いたら動かす）",'need-user',null],
 ["ask/1.md: ログインをお願い。demo-shop-check のセッションが止まった",'need-user',null],
 ["リリースされたら知らせてほしい",'note',null],
 ["返事が来たら知らせてほしい",'note',null],
 ["関係: 未判定。冒頭: そのまま転送してもらって大丈夫です",'note',null],
])test('頼みの判定 '+text,()=>{
 assert.deepEqual(relayRequest(text,{self:'self',ids,state}),want);
});

test('ID は単語だけ。自分、cos、パス、拡張子、部分一致を除く',()=>{
 const detect=text=>relayRequest(text+' お願い',{ids:['a.b','self','cos'],self:'self',state:'note'});
 assert.equal(detect('self cos axb a.b.md /a.b a.b/1 pre-a.b a.b_'),null);
 assert.deepEqual(detect('a.b. a.b'),{hints:['a.b']});
});

test('依頼は重複も残し不正な日付は null、次の節の本文を含めない',()=>{
 const sections=requestSections('## 依頼 2（2026-02-28 12:01）\n本文\n## 依頼 2（2026-02-29 01:00）\n次');
 assert.deepEqual(sections.map(s=>[s.number,s.at,s.body.trim()]),[[2,new Date(2026,1,28,12,1).toISOString(),'本文'],[2,null,'次']]);
});
