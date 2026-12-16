// node test/sessions-layout-fixture.js で架空の画面を確認する。
import {createServer} from 'node:http';
import {readAssets} from '../src/io/read-sources.js';
import {buildBoard} from '../src/judge/build-board.js';
import {status,url} from './pr-fixture.js';

const text=text=>({kind:'text',text});
const command=result=>({ok:true,stdout:JSON.stringify({result})});
const started=Date.now();
const report='集計処理を分割し、前月と今月の表示を照合しています。期間の境界をまたぐ注文を確認し、差分がなくなったら検証用のレポートを公開します。確認結果の詳細は https://example.test/reports/'+'monthly-summary-'.repeat(6)+'preview にまとめます。';
const rows=[
  ['月次レポートの集計を高速化','working','working',report+' '+url],
  ['検索画面の表示を調整','idle','working','小さな画面での表示を検証しています。'],
  ['公開する集計期間を決める','idle','need-user','前月分も含めますか？'],
  ['翻訳のレビューを依頼','idle','need-external','翻訳チームからの回答を待っています。'],
  ['古い索引を整理','idle','working','索引の一覧を出力しました。'],
  ['調査メモ','idle'],
  ['データの取り込み','blocked'],
];

export function fixtureBoard(){
  const tasks={},workspaces=[],agents=[];
  const ledger=['## 進行中','| ID | 状態 | 題 | workspace |','| --- | --- | --- | --- |'];
  for(const [i,[label,agent_status,state,message]] of rows.entries()){
    const number=i+1,workspace_id='w'+number,pane_id=workspace_id+':p1',id='DEMO-'+(101+i);
    workspaces.push({workspace_id,label,number});
    agents.push({workspace_id,pane_id,name:number===5?'other':id,agent:'claude',agent_status,
      cwd:'/example/demo-'+(i%2?'frontend':'backend'),terminal_title_stripped:label+'の作業'});
    if(!state)continue;
    ledger.push('| '+id+' | 作業中 | '+label+' | '+workspace_id+' |');
    const at=new Date(started-[1,47,18,95,120][i]*60000).toISOString().slice(0,19)+'Z';
    tasks[id]={
      state:text(['- workspace: '+workspace_id,'- 主担当: 名前 '+id+' / pane '+pane_id+' / セッションは lead',
        '## 依頼','| 番号 | 中身 | 送達 |','| --- | --- | --- |','| 1 | '+label+' | 送信済み |'].join('\n')),
      lead:text('demo'),report:text([1,at,1,state,pane_id,message].join('\t')),
    };
  }
  const now=new Date();
  const prStatuses={entries:new Map([[url,{status:status(),checkedAt:now.toISOString()}]])};
  const board=buildBoard({ledger:text(ledger.join('\n')),tasks,cosState:text('pane=w6:p1'),
    agents:command({agents}),workspaces:command({workspaces})},now,{prStatuses});
  return {...board,settings:{via:'local',answers:'off',notify:'none',notifyPermission:'off'},
    canWrite:false,canPaneSend:false,canPermissionSend:false,canRunWork:false,canOperateMac:false};
}

if(process.argv[1]===import.meta.filename){
  const assets=await readAssets();
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");
    if(req.url==='/api/board'){
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify(fixtureBoard()));
      return;
    }
    const asset=assets[req.url];
    if(!asset){res.writeHead(404);res.end();return;}
    res.setHeader('Content-Type',asset.type);
    res.end(asset.body);
  });
  server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/sessions'));
}
