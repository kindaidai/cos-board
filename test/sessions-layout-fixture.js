// node test/sessions-layout-fixture.js で架空の画面を確認する。
import {createServer} from 'node:http';
import {readAssets} from '../src/io/read-sources.js';
import {timelineTaskIds,buildTimeline} from '../src/judge/timeline.js';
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
  ['定期処理の見張り','idle','need-external','前回分を確認しました。次の実行を待っています。',true],
];

const ago=minutes=>new Date(started-minutes*60000).toISOString();
function history(i,pane,state,message){
  if(i===4)return {report:{kind:'missing'}};
  const lines=[];
  function add(minutes,status,body){
    const at=ago(minutes).slice(0,19)+'Z';
    lines.push([lines.length+1,at,1,status,pane,body].join('\t'));
  }
  const records=[];
  function ask(start,end){
    records.push({number:records.length+1,open:{at:ago(start)},answer:end==null?null:{at:ago(end)}});
  }
  if(i!==3){
    add(650,'working','対象のデータを確認しています。');
    add(530,'need-external','集計結果を待っています。');
    add(450,'done','対象を確認しました。');
    add(345,'working','変更を始めました。');
    if(i===0){
      ask(300,300-1/60);
      for(let n=0;n<54;n++)add(280-n*5,n%5?'working':'note','検証 '+(n+1)+' 件目');
    }
    if(i===1)ask(310,220);
    if(i===2)ask(60);
  }
  add([1,47,18,780][i]??63,state,message);
  return {report:text(lines.join('\n')),records};
}

function snapshot(){
  const tasks={},workspaces=[],agents=[];
  const ledger=['## 進行中','| ID | 状態 | 題 | workspace |','| --- | --- | --- | --- |'];
  for(const [i,[label,agent_status,state,message,resident]] of rows.entries()){
    const number=i+1,workspace_id='w'+number,pane_id=workspace_id+':p1',id='DEMO-'+(101+i);
    workspaces.push({workspace_id,label,number});
    agents.push({workspace_id,pane_id,name:number===5?'other':id,agent:'claude',agent_status,
      cwd:'/example/demo-'+(i%2?'frontend':'backend'),terminal_title_stripped:label+'の作業'});
    if(!state)continue;
    ledger.push('| '+id+' | 作業中 | '+label+' | '+workspace_id+' |');
    tasks[id]={
      state:text([...(resident?['- 常駐: はい']:[]),'- workspace: '+workspace_id,'- 主担当: 名前 '+id+' / pane '+pane_id+' / セッションは lead',
        '## 依頼','| 番号 | 中身 | 送達 |','| --- | --- | --- |','| 1 | '+label+' | 送信済み |'].join('\n')),
      lead:text('demo'),...history(i,pane_id,state,message),
    };
  }
  const now=new Date();
  const prStatuses={entries:new Map([[url,{status:status(),checkedAt:now.toISOString()}]])};
  const board=buildBoard({ledger:text(ledger.join('\n')),tasks,cosState:text('pane=w6:p1'),
    agents:command({agents}),workspaces:command({workspaces})},now,{prStatuses});
  return {tasks,now,board:{...board,settings:{via:'local',answers:'off',notify:'none',notifyPermission:'off'},
    canWrite:false,canPaneSend:false,canPermissionSend:false,canRunWork:false,canOperateMac:false}};
}

export function fixtureBoard(){
  return snapshot().board;
}

export function fixtureTimeline(hours=12){
  const {tasks,now,board}=snapshot();
  return buildTimeline({tasks,now,ids:timelineTaskIds(board),hours});
}

if(process.argv[1]===import.meta.filename){
  const assets=await readAssets();
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");
    const {pathname,searchParams}=new URL(req.url,'http://localhost');
    if(pathname==='/api/board'||pathname==='/api/timeline'){
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify(pathname==='/api/board'?fixtureBoard():fixtureTimeline(Number(searchParams.get('hours')??12))));
      return;
    }
    const asset=assets[pathname];
    if(!asset){res.writeHead(404);res.end();return;}
    res.setHeader('Content-Type',asset.type);
    res.end(asset.body);
  });
  server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/sessions'));
}
