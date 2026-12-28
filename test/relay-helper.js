import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fakeHerdr} from './helpers.js';
import {createHerdr} from '../src/io/herdr-cli.js';

export const heading='## 依頼 1（2026-01-01 00:00）\n';
export const ledger='## 進行中\n| ID | 状態 |\n| --- | --- |\n';
export async function setup(t){
 const home=await mkdtemp(join(tmpdir(),'relay-'));
 t.after(()=>rm(home,{recursive:true,force:true}));
 const cosRoot=join(home,'develop/.cos'),path=(...parts)=>join(cosRoot,...parts);
 const put=(file,text)=>writeFile(path(file),text);
 const get=async file=>JSON.parse(await readFile(path(file),'utf8'));
 for(const id of ['foo','bar','baz']){
  await mkdir(path('tasks',id),{recursive:true});
  await put('tasks/'+id+'/lead','lead');
 }
 await put('cos.state','session=chief\n');
 await put('ledger.md',ledger+'| foo | 作業中 |\n');
 const state=(id,delivery)=>put('tasks/'+id+'/state.md','- workspace: （未作成）\n- 主担当: 名前 '+id+' / pane （未起動） / セッションは lead\n## 依頼\n| 番号 | 送達 |\n| --- | --- |\n| 1 | '+delivery+' |\n');
 await state('foo','送信済み');
 function cli(command,args,session){
  const r=spawnSync('bin/cos-'+command,args,{encoding:'utf8',env:{...process.env,HOME:home,CLAUDE_CODE_SESSION_ID:session}});
  if(r.error)throw r.error;
  return r;
 }
 const report=(...args)=>cli('report',args,'lead');
 const relay=(...args)=>cli('relay',['--cos-root',cosRoot,...args],'chief');
 return {path,put,get,state,cli,report,relay,cosRoot,stateDir:join(home,'state'),herdr:createHerdr({path:fakeHerdr})};
}
