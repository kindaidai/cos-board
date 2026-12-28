import test from 'node:test';
import assert from 'node:assert/strict';
import {mentionedIds,relayRequest} from '../src/judge/relay-text.js';
import {requestSections} from '../src/parse/brief.js';

const ids=["demo-b","demo-shop","demo-pay-b","demo-docs","demo-101-b","demo-list","demo-shop-check"];
for(const [text,state,want] of [
 ["図書館の絵本を demo-shop へ CoS から届けてほしい",'note',{"hints":["demo-shop"]}],
 ["花壇の種を demo-shop へ分けてほしい。demo-pay-b にも植えてほしい",'note',{"hints":["demo-shop","demo-pay-b"]}],
 ["CoS へ、図書館の地図を demo-docs に送ってほしい",'note',{"hints":["demo-docs"]}],
 ["CoS へ、花壇の柵を白く塗ってほしい",'note',{"hints":[]}],
 ["図書館の椅子は demo-pay-b、机は demo-101-b から借りてほしい",'note',{"hints":["demo-pay-b","demo-101-b"]}],
 ["花壇の名前を考えるセッションを立ててほしい",'note',{"hints":[]}],
 ["図書館の朗読会の中継をお願いします",'note',{"hints":[]}],
 ["CoS から demo-pay-b へ花壇の苗を届けてください",'note',{"hints":["demo-pay-b"]}],
 ["図書館の看板は CoS が描いてほしい",'note',{"hints":[]}],
 ["花壇の水やりは CoS 側で引き受けてほしい",'note',{"hints":[]}],
 ["図書館の屋根は何色？ CoS へ、色見本を並べてほしい",'need-user',{"hints":[]}],
 ["花壇に demo-shop が植えてほしい花はヒマワリだ",'note',null],
 ["図書館の愛称を CoS への返事に添えてほしい",'need-user',null],
 ["花壇の広さは決まった。CoS への返事で苗の数を教えてほしい",'need-user',null],
 ["図書館の鍵をお願い。demo-shop-check は休館中",'need-user',null],
 ["花壇に芽が出たら教えてほしい",'note',null],
 ["図書館が開いたら鈴を鳴らしてほしい",'note',null],
 ["花壇の鉢は移してもらって構いません",'note',null],
 ["図書館の棚の高さは CoS で判断してほしい",'note',{hints:[]}],
 ["CoS では花壇の柵を作った。咲いたら教えてほしい",'note',null],
 ["CoS での確認は済み。図書館が開いたら教えてほしい",'note',null],
 ["図書館の本を CoS に選んでほしい",'note',{hints:[]}],
 ["花壇の苗は CoS から配ってほしい",'note',{hints:[]}],
 ["CoS による図書館の展示を見てほしい",'note',null],
 ["花壇の柵の塗り替えを別のタスクとして立ててほしい",'note',{hints:[]}],
 ["図書館の棚の分は、新しいセッションを作って地図を渡してほしい",'note',{hints:[]}],
 ["花壇の井戸の件は別タスクの起票をお願いしたい",'note',{hints:[]}],
 ["図書館の時計は修理の担当に回してください",'note',{hints:[]}],
 ["この種は別のタスクへ渡してほしい",'note',{hints:[]}],
 ["図書館の看板は他の担当へ引き継いでください",'note',{hints:[]}],
 ["花壇の別の列に水をまいてほしい",'note',null],
 ["図書館の担当が決まったら教えてほしい",'note',null],
 ["図書館で demo-b が読んで欲しい本を選んだ",'note',null],
])test('頼みの判定 '+text,()=>{
 assert.deepEqual(relayRequest(text,{self:'self',ids,state}),want);
});

for(const ending of ['でほしい','で欲しい','でください','で下さい','でもらえますか','でいただけますか','でいただきたい']){
 test('頼みの判定 花壇の水やりを demo-b に引き継い'+ending,()=>{
  assert.deepEqual(relayRequest('花壇の水やりを demo-b に引き継い'+ending,{self:'self',ids,state:'note'}),{hints:['demo-b']});
 });
}

test('ID は単語だけ。自分、cos、パス、拡張子、部分一致を除く',()=>{
 const detect=text=>relayRequest(text+' お願い',{ids:['a.b','self','cos'],self:'self',state:'note'});
 assert.equal(detect('self cos axb a.b.md /a.b a.b/1 pre-a.b a.b_'),null);
 assert.deepEqual(detect('a.b. a.b'),{hints:['a.b']});
});

test('依頼は重複も残し不正な日付は null、次の節の本文を含めない',()=>{
 const sections=requestSections('## 依頼 2（2026-02-28 12:01）\n本文\n## 依頼 2（2026-02-29 01:00）\n次');
 assert.deepEqual(sections.map(s=>[s.number,s.at,s.body.trim()]),[[2,new Date(2026,1,28,12,1).toISOString(),'本文'],[2,null,'次']]);
});

test('頼みの言葉がなくても本文に出た ID を候補順に一度だけ拾う',()=>{
 assert.deepEqual(mentionedIds('DEMO-102 cos DEMO-101 DEMO-103 DEMO-102 DEMO-104-b',['DEMO-103','DEMO-101','cos','DEMO-102','DEMO-102','DEMO-104'],'DEMO-101'),['DEMO-103','DEMO-102']);
});
