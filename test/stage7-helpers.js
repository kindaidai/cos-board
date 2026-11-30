import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setup,question} from './answer-helpers.js';
import * as ops from '../src/answer/operations.js';
export const now=new Date('2026-11-30T00:00:00Z');
export const ledger='## 進行中\n| ID | 状態 | 題 | workspace |\n| --- | --- | --- | --- |\n';
export const agent={name:'cos',workspace_id:'wC1',pane_id:'wC1:p1',agent:'claude',agent_session:'cos-session',agent_status:'idle'};
export const herdr={ok:true,agents:[agent],workspaces:[{workspace_id:'wC1',number:1,label:'窓口'}]};
export const fakeHerdr={list:async kind=>({ok:true,stdout:JSON.stringify({result:{[kind==='agent'?'agents':'workspaces']:kind==='agent'?herdr.agents:herdr.workspaces}})})};
export async function cosFixture(t) {
 const f=await setup(t),dir=join(f.root,'tasks','cos','ask');await mkdir(dir,{recursive:true});
 await writeFile(join(f.root,'ledger.md'),ledger);await writeFile(join(f.root,'cos.state'),'pane=wC1:p1\nsession=cos-session\n');
 await writeFile(join(dir,'../lead'),'cos-session\n');await writeFile(join(dir,'1.md'),question);
 const args={...f.args,id:'cos',actor:{role:'lead',session:'cos-session'}};
 await ops.openAsk(args);
 await writeFile(join(dir,'wait.json'),JSON.stringify({version:1,task:'cos',session:'cos-session',owner:randomUUID(),pid:123,startedAt:now.toISOString(),at:now.toISOString()}));
 return {...f,dir,args};
}
