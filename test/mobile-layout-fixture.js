// 手動の390pxブラウザ検証: node test/mobile-layout-fixture.js（Ctrl-Cで終了）。
// 配置だけを見る。remote の動き（10 秒間隔・トークンなし）は見られない。
import {createServer} from 'node:http';import {readAssets} from '../src/io/read-sources.js';
const assets=await readAssets();
const title='定期レポートの公開前に、更新内容の確認方法と公開の進め方を選んでください';
const choices=[
  {id:1,text:'担当者が更新内容と数値の根拠を確認してから公開します。確認結果を記録に残し、差分が見つかった場合は公開をいったん止め、修正を終えてから再度確認します。',recommended:true},
  {id:2,text:'まず検証用の画面に公開して関係者に確認を依頼します。表示と集計が正しいことを確かめた後に本番へ反映し、問題があれば検証用の状態に戻して修正します。',recommended:false},
  {id:3,text:'今回は公開を延期し、変更点を項目ごとに分けて追加調査します。担当者が再確認できるように確認手順と未解決の点を整理し、次の公開予定を改めて決めます。',recommended:false},
  {id:4,text:'影響の小さい項目だけを先に公開し、残りの項目は確認後に公開します。先に公開する範囲と見送る範囲を記録し、利用者に状況を伝える短い案内を用意します。',recommended:false},
];
const question='集計方法の変更を含む定期レポートを公開します。確認時間と影響範囲を踏まえ、どの方法で進めますか？';
const body=`# ask/1 ${title}
- 依頼: 公開担当

## 問い
${question}

## 選択肢
${choices.map(c=>`${c.id}. ${c.text}${c.recommended?'（推奨）':''}`).join('\n')}

## 判断の材料
| 確認項目 | 対象 | 状況 | 影響 | 次の手順 |
| --- | --- | --- | --- | --- |
| 集計の期間 | 月次レポート | 確認済み | 表示範囲 | 記録を保存 |
| 除外するデータ | 検証用レコード | 確認待ち | 合計値 | 担当者が照合 |
| グラフの表示 | 小さい画面 | 確認済み | 読みやすさ | 最後に再確認 |
| 前月との差分 | 件数と比率 | 調査中 | 比較結果 | 根拠を追記 |
| 公開の時刻 | 利用者向け画面 | 調整中 | 閲覧の予定 | 関係者へ案内 |
| 戻す手順 | 前の公開内容 | 準備済み | 復旧の時間 | 手順を共有 |

- 公開前に確認結果と担当者を記録してください。
- 追加の確認が必要な項目は、メモ欄に理由を残してください。
- 問題を見つけた場合は公開を止め、戻す手順を確認してください。
`;
const ask={number:1,file:'1.md',title,question,options:[],choices,body,answered:false,canAnswer:true,openId:'layout-open'};
const turn={key:'ask:DEMO-101:1.md',kind:'ask',taskId:'DEMO-101',askFile:'1.md',title,summary:title,options:[],question,canAnswer:true,canFocus:true,workspace:{id:'wD1',number:1}};
const card={kind:'task',id:'DEMO-101',title,workspace:turn.workspace,badges:[],asks:[ask],state:'あなた待ち',ledgerState:'作業中',repos:[],prs:[],panes:[],canFocus:true};
const board={generatedAt:new Date().toISOString(),ledger:{ok:true},alerts:[],drafts:[],columns:[{key:'your-turn',title:'あなたの番',available:true,cards:[card]}],turns:[turn],canWrite:true,canPaneSend:false,canOperateMac:false,settings:{answers:'on',via:'remote'}};
let registered=true;
const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/api/board'){res.setHeader('Content-Type','application/json');res.writeHead(registered?200:401);res.end(JSON.stringify(registered?board:{code:'pair_required'}));return;}
  if(req.url==='/test/unregister'){registered=false;res.writeHead(204);res.end();return;}
  if(req.url==='/api/pair'){registered=true;res.writeHead(204);res.end();return;}
  const asset=assets[req.url];res.writeHead(asset?200:404,{'Content-Type':asset?.type??'text/plain'});res.end(asset?.body??'missing');
});
server.listen(0,'127.0.0.1',()=>console.log(`http://127.0.0.1:${server.address().port}`));
process.once('SIGTERM',()=>server.close());process.once('SIGINT',()=>server.close());
