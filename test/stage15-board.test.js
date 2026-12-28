import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {once} from 'node:events';
import {setup,question} from './answer-helpers.js';
import {openAsk,putAnswer,hashAsk} from '../src/answer/operations.js';
import {answerability} from '../src/answer/answerability.js';
import {taskAsks} from '../src/judge/task-asks.js';
import {buildTurns} from '../src/judge/turns.js';
import {createApp} from '../src/server/app.js';
import {createTurnWatch} from '../src/server/turn-watch.js';
const now=new Date('2026-11-30T00:00:00Z');
const work='# ask/1 手作業\n- 件: 作業の確認\n- 種類: 作業\n## 作業\nコマンドを実行してください\n';
function asks(text,records=[]){return taskAsks({asks:{kind:'list',files:[{name:'1.md',source:{kind:'text',text},sha256:hashAsk(text)}]},brief:{kind:'text',text:''},state:{requestsTrusted:true,requests:[]},records}).asks;}
const card=items=>({kind:'task',id:'DEMO-101',title:'デモ',workspace:{id:'wD1',number:1},canFocus:true,asks:items,panes:[{role:'sibling',paneId:'wD1:p2',status:'idle'},{role:'lead',paneId:'wD1:p1',status:'idle'}]});
test('未公開でも本人指定を回答不可理由にする',()=>{
 const result=answerability({enabled:true,row:{id:'DEMO-101',ledgerStateRaw:'作業中',workspace:'wD1'},state:{structureTrusted:true,phase:'稼働',workspace:'wD1',lead:{name:'DEMO-101',pane:'wD1:p1'}},lead:'lead-session',herdr:{ok:true,workspaces:[{workspace_id:'wD1'}],agents:[{name:'DEMO-101',pane_id:'wD1:p1',workspace_id:'wD1',agent:'claude',agent_session:'lead-session',agent_status:'idle'}]},ask:{protocol:1,paneOnly:true},now});
 assert.deepEqual(result,{ok:false,code:'pane_only',reason:'本人が主担当の pane で直接答えます'});
});
test('taskAsksはopenを優先し本人指定は原文とのORにする',()=>{
 for(const [open,source,form,paneOnly] of [[{},work,'question',false],[{form:'question',paneOnly:false},work+'\n','question',false],[{form:'work',paneOnly:true},question,'work',true],[{form:'question',paneOnly:false},question.replace('\n','\n- 本人: ペイン\n'),'question',true]]){
 const [ask]=asks(source,[{number:1,open:{...open,request:2,options:[],at:now.toISOString()},answer:null}]);assert.equal(ask.form,form);assert.equal(ask.paneOnly,paneOnly);
 }
});
test('作業もaskのまま主担当paneを伝え、他の行は既定値を持つ',()=>{
 const c=card(asks(work)),[turn]=buildTurns([c],now);assert.equal(turn.kind,'ask');assert.equal(turn.form,'work');assert.equal(turn.paneOnly,false);assert.equal(turn.leadPaneId,'wD1:p1');
 c.panes=[];assert.equal(buildTurns([c],now)[0].leadPaneId,null);
 c.asks=[];c.nextAction='あなた: 手で確認';const [manual]=buildTurns([c],now);assert.equal(manual.form,null);assert.equal(manual.paneOnly,false);assert.equal(manual.leadPaneId,null);
});
for(const [name,source,choice,note,status,reason] of [
 ['本人指定',question.replace('\n','\n- 本人: pane\n'),1,'',409,'pane_only'],
 ['作業の選択なし',work,null,'補足',400,null],['できない理由なし',work,2,'',400,null]
])test(`HTTPが保存時にも検査する: ${name}`,async t=>{
 const f=await setup(t);await writeFile(join(f.dir,'1.md'),source);const opened=await openAsk(f.args);assert.equal(opened.code,'ok');
 const token='a'.repeat(64),server=createApp({readBoard:async()=>({drafts:[],columns:[{cards:[{kind:'task',id:f.args.id,asks:[{number:1,openId:opened.open.openId,canAnswer:true}]}]}]}),answers:{enabled:true,token,submit:args=>putAnswer({...args,cosRoot:f.root})},log:()=>{}});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}`;
 const response=await fetch(url+'/api/answer',{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-CoS-Board-Token':token},body:JSON.stringify({taskId:f.args.id,ask:1,openId:opened.open.openId,choice,note})});
 assert.equal(response.status,status);if(reason)assert.equal((await response.json()).reason,reason);await assert.rejects(readFile(join(f.dir,'1.answer.json')),{code:'ENOENT'});
});
test('作業の通知名があなたの作業になる',async()=>{
 const calls=[],watch=createTurnWatch({getBoard:async()=>({herdr:{ok:true},turns:buildTurns([card(asks(work))],now),drafts:[],columns:[]}),notify:async m=>{calls.push(m);return {ok:true};},log:()=>{},clock:{now:()=>+now,setTimeout:()=>1,clearTimeout:()=>{}}});
 await watch.start();watch.stop();assert.match(calls[0].body,/あなたの作業/);
});
