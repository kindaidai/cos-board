// 手動の390pxブラウザ検証: node test/mobile-layout-fixture.js（Ctrl-Cで終了）。
// 配置だけを見る。remote の動き（10 秒間隔・トークンなし）は見られない。
import {createServer} from 'node:http';import {readAssets} from '../src/io/read-sources.js';
const assets=await readAssets();
const long='確認の文章と長い識別子ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(5);
const ask={number:1,file:'1.md',title:long,question:long,options:[],choices:[{id:1,text:long,recommended:true},{id:2,text:'待つ',recommended:false}],body:'# 確認\n'+long,answered:false,canAnswer:true,openId:'layout-open'};
const turn={key:'ask:DEMO-101:1.md',kind:'ask',taskId:'DEMO-101',askFile:'1.md',title:long,summary:long,options:[],question:long,canAnswer:true,canFocus:true,workspace:{id:'wD1',number:1}};
const card={kind:'task',id:'DEMO-101',title:long,workspace:turn.workspace,badges:[],asks:[ask],state:'あなた待ち',ledgerState:'作業中',repos:[],prs:[],panes:[],canFocus:true};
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
