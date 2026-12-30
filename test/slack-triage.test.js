import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile,stat,unlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {setup,question} from './answer-helpers.js';
import {openAsk,withdrawAsk} from '../src/answer/operations.js';
import {readCheckExtras} from '../src/check/read-extras.js';
const url='https://a.slack.com/archives/C01/p1798199591421519',id='C01:1798199591.421519',other=url.replace('C01','D02'),ref=url.replace('519','520');
const at='2026-01-01T00:00:00Z',since={v:1,at,kind:'since'},ask={v:1,at,id,kind:'ask',ask:1,openId:'one',url};
const no={v:1,at,id,kind:'no-reply',reason:'秘密'},done={v:1,at,id,kind:'replied',ref};
const json=JSON.stringify,path=root=>join(root,'slack','triage.jsonl');
test('空行・末尾改行なし・最後の印・公開IDとURL・理由と返信URLの除外',async()=>{
 const {parseSlackTriage:parse}=await import('../src/parse/slack-triage.js');
 assert.deepEqual(parse(''),{ok:true,since:null,marks:new Map()});
 for(const [row,mark] of [[ask,{kind:'ask',at,ask:1,openId:'one',url}],[no,{kind:'no-reply',at,reason:no.reason}],[done,{kind:'replied',at}]]){
  assert.deepEqual(parse([json(since),'',json(no),json(row)].join('\n')),{ok:true,since:at,marks:new Map([[id,mark]])});
 }
});
test('途中・末尾の破損、起点の重複、形違いは行番号つきで失敗',async()=>{
 const {parseSlackTriage:parse}=await import('../src/parse/slack-triage.js');
 for(const bad of ['{','{\n'+json(no),...[since,{...since,id},{...ask,v:2},{...ask,kind:'unknown'},{...ask,at:'bad'},{...ask,id:'C:1.2'},{...ask,ask:0},{...ask,openId:undefined},{...ask,url:other},{...ask,url:url+'?'+'x'.repeat(500)},{...done,ref:'x'},{...no,reason:''},{...no,reason:'\t'},{...no,reason:'a'.repeat(201)}].map(v=>json(v))]){
  const result=parse(json(since)+'\n\n'+bad);assert.equal(result.ok,false,bad);assert.match(result.reason,/3/);
 }
});
function cli(root,status,...args){
 const r=spawnSync(process.execPath,['bin/cos-slack-triage.js','--cos-root',root,...args],{encoding:'utf8'});
 assert.equal(r.status,status,r.stderr);assert.doesNotMatch(r.stdout+r.stderr,/秘密/);
 if(status){assert.ok(r.stderr.trim());assert.equal(r.stdout,'');}
 return r;
}
test('sinceは一度だけ、readCheckExtrasから読める。未来と不正日時を拒否',async t=>{
 const {root}=await setup(t);
 cli(root,2,'since','2999-01-01T00:00:00Z');cli(root,2,'since','bad');cli(root,0,'since');
 const e=await readCheckExtras({cosRoot:root,stateDir:join(root,'state')});
 assert.ok(Date.parse(e.slackTriage.since)<=Date.now());assert.ok(cli(root,2,'since').stderr.includes(e.slackTriage.since));
});
test('追記の権限・改行・複数件・壊れた記録と上限直前での拒否',async t=>{
 const {root}=await setup(t),file=path(root);cli(root,0,'since',at);
 assert.equal((await stat(file)).mode&0o777,0o600);assert.equal((await stat(join(root,'slack'))).mode&0o777,0o700);
 await writeFile(file,json(since));
 assert.equal(cli(root,0,'no-reply','秘密',url,other).stdout,'no-reply\t'+id+'\nno-reply\tD02:1798199591.421519\n');
 cli(root,0,'replied',ref,url);
 const lines=(await readFile(file,'utf8')).trim().split('\n');assert.equal(lines[0],json(since));assert.equal(lines.length,4);
 assert.equal(JSON.parse(lines[1]).reason,'秘密');assert.equal(JSON.parse(lines[3]).ref,ref);
 for(const data of ['{',' '.repeat(1048570),'\n'.repeat(1048577)]){
  await writeFile(file,data);cli(root,2,'no-reply','秘密',url);assert.ok(await readFile(file,'utf8').then(s=>s===data));
 }
});
test('理由・URL・返信先workspace・前後関係を全件確かめてから追記',async t=>{
 const {root}=await setup(t);
 for(const reason of ['','a'.repeat(201),'a\nb'])cli(root,2,'no-reply',reason,url);
 cli(root,2,'no-reply','秘密',url,'bad');
 for(const reply of ['bad',ref.replace('a.slack','b.slack'),url,url.replace('519','518')])cli(root,2,'replied',reply,url);
 await assert.rejects(stat(path(root)),{code:'ENOENT'});
});
test('公開札と本文、選択肢、取り下げを照合し、複数URLを一括登録',async t=>{
 const {root,args}=await setup(t),dir=join(root,'tasks','cos','ask'),file=join(dir,'1.md');
 await mkdir(dir,{recursive:true});await writeFile(join(dir,'../lead'),'cos-session\n');
 const params={...args,id:'cos',actor:{role:'lead',session:'cos-session'}};
 const body=question.split('1. **')[0]+'1. 担当を立てる（推奨）\n2. 自分で返す\n3. 返さない：理由\n## 判断の材料\n'+url+'\n'+other+'\n';
 await writeFile(file,body);cli(root,2,'ask','1',url);
 assert.equal((await openAsk(params)).code,'ok');
 await writeFile(join(dir,'2.md'),body.replace('ask/1','ask/2').replace('返さない','返さないで'));
 assert.equal((await openAsk({...params,ask:2})).code,'ok');cli(root,2,'ask','2',url);
 cli(root,2,'ask','1',url,ref);await writeFile(file,body+'変更');cli(root,2,'ask','1',url);
 await unlink(file);cli(root,2,'ask','1',url);await writeFile(file,body);
 await assert.rejects(stat(path(root)),{code:'ENOENT'});
 cli(root,0,'ask','1',url,other);const saved=await readFile(path(root),'utf8'),rows=saved.trim().split('\n').map(JSON.parse);
 assert.deepEqual(rows.map(r=>r.url),[url,other]);assert.equal(rows[0].openId,JSON.parse(await readFile(join(dir,'1.open.json'))).openId);
 assert.equal((await withdrawAsk({...params,reason:'終了'})).code,'ok');cli(root,2,'ask','1',url);
 await writeFile(join(dir,'1.open.json'),'{');cli(root,2,'ask','1',url);assert.equal(await readFile(path(root),'utf8'),saved);
});
test('同時刻・過去の返信はチャンネルを問わず記録全体を不正にする',async()=>{
 const {parseSlackTriage}=await import('../src/parse/slack-triage.js');
 for(const ref of [other,url.replace('519','518')])
  assert.deepEqual(parseSlackTriage([since,ask,{...done,ref}].map(row=>json(row)).join('\n')),{ok:false,reason:'triage.jsonl の 3 行目が不正です'});
});
