#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (process.env.FAKE_HERDR_CALLS) appendFileSync(process.env.FAKE_HERDR_CALLS, `${JSON.stringify(args)}\n`);
await new Promise(resolve => setTimeout(resolve, Number(process.env.FAKE_HERDR_DELAY ?? 0)));
if (process.env.FAKE_HERDR_FAIL === args[0] || process.env.FAKE_HERDR_FAIL === 'all') {
  console.log(JSON.stringify({error: {message: 'fixture の取得失敗'}})); process.exit(1);
}
if(args[0]==='tab'&&args[1]==='create'){console.log(JSON.stringify({id:'cli:tab:create',result:{type:'tab_created',root_pane:{pane_id:'wD1:p7',workspace_id:args[3],tab_id:'wD1:t3'}}}));process.exit(0);}
if(args[0]==='pane'&&args[1]==='run'){const mode=process.env.FAKE_PANE_RUN;if(mode==='kill')process.kill(process.pid,'SIGKILL');if(mode==='invalid'){console.log('invalid');process.exit(0);}// 実物（0.9.5）は成功で何も出さずに 0、断りは id が cli:request の JSON で 1。
if(mode==='refused'){console.log(JSON.stringify({error:{code:'pane_not_found',message:'pane not found'},id:'cli:request'}));process.exit(1);}if(mode==='other-error'){console.log(JSON.stringify({error:{code:'internal',message:'x'},id:'cli:request'}));process.exit(1);}process.exit(0);}
if(args[0]==='pane'&&args[1]==='read'){if(JSON.stringify(args.slice(3))!==JSON.stringify(['--source','recent-unwrapped','--lines',args[6],'--format','text']))process.exit(2);console.log(process.env.FAKE_PANE_TAIL??'example');process.exit(0);}
if(args[0]==='pane'&&args[1]==='close'){console.log(JSON.stringify({id:'cli:pane:close',result:{closed:true}}));process.exit(0);}
if(args[0]==='pane'&&args[1]==='send-keys'){
 const mode=process.env.FAKE_SEND_KEY;if(mode==='kill')process.kill(process.pid,'SIGKILL');if(mode==='invalid'){console.log('invalid');process.exit(0);}
 if(mode==='refused'){console.log(JSON.stringify({error:{code:'pane_not_found',message:'pane not found'},id:'cli:request'}));process.exit(1);}
 if(mode==='wrong-id'){console.log(JSON.stringify({error:{code:'pane_not_found'},id:'bad'}));process.exit(1);}
 if(mode==='other-error'){console.log(JSON.stringify({error:{code:'internal',message:'x'},id:'cli:request'}));process.exit(1);}
 process.exit(0);
}
if(args[0]==='agent'&&args[1]==='get'){console.log(JSON.stringify({id:'cli:agent:get',result:{type:'agent_info',agent:{pane_id:args[2],workspace_id:'wD1',agent:'claude',agent_status:'blocked',state_change_seq:123}}}));process.exit(0);}
if(args[0]==='agent'&&args[1]==='wait'){console.log(JSON.stringify({id:'cli:agent:wait',result:{}}));process.exit(0);}
if(args[0]==='agent'&&args[1]==='prompt'){
 const mode=process.env.FAKE_PANE_PROMPT??'working';
 if(JSON.stringify(args.slice(4))!==JSON.stringify(['--wait','--until','working','--until','blocked']))process.exit(2);
 if(mode==='kill')process.kill(process.pid,'SIGKILL');
 if(['{}','null','invalid'].includes(mode)){console.log(mode);process.exit(0);}
 if(['working','idle','wrong-id','wrong-pane'].includes(mode)){console.log(JSON.stringify({id:mode==='wrong-id'?'bad':'cli:agent:prompt',result:{agent:{pane_id:mode==='wrong-pane'?'wD1:p9':args[2],agent_status:mode==='idle'?'idle':'working'}}}));process.exit(0);}
 console.log(JSON.stringify({id:'cli:agent:prompt',error:{code:mode,message:args[3]}}));process.exit(1);
}
if (args[0] === 'notification' && args[1] === 'show') {
  if(args.length!==7||args[3]!=='--body'||args[5]!=='--sound'||!['none','done','request'].includes(args[6]))process.exit(2);
  if(process.env.FAKE_HERDR_NOTIFY_FAIL)process.exit(1);
  const limited=Boolean(process.env.FAKE_HERDR_NOTIFY_RATE);
  console.log(JSON.stringify({result:{reason:limited?'rate_limited':'shown',shown:!limited}}));
} else if (args[0] === 'agent' && args[1] === 'read') {
  if (args.length !== 9 || args[3] !== '--source' || args[4] !== 'visible' || args[5] !== '--lines' || !/^(?:[1-9]\d?|1\d\d|200)$/.test(args[6]) || args[7] !== '--format' || args[8] !== 'text') process.exit(2);
  if (process.env.FAKE_HERDR_READ_FAIL) {
    console.log(JSON.stringify({error:{code:'agent_not_found',message:'fixture の pane がありません'}})); process.exit(1);
  }
  console.log(process.env.FAKE_HERDR_SCREEN ?? readFileSync(new URL('./screen-permission.txt',import.meta.url),'utf8'));
} else if (args[0] === 'workspace' && args[1] === 'focus' && args.length === 3) {
  if (process.env.FAKE_HERDR_FOCUS_FAIL) process.exit(1);
  console.log('{}');
} else if (args[0] === 'agent' && args[1] === 'focus' && args.length === 3) {
  if (process.env.FAKE_HERDR_FOCUS_FAIL) {
    console.log(JSON.stringify({error:{code:'agent_not_found',message:`agent target ${args[2]} not found`},id:'cli:agent:focus'})); process.exit(1);
  }
  console.log(JSON.stringify({result:{agent:{pane_id:args[2],focused:true}},type:'agent_info'}));
} else if (args[0] === 'workspace' && args[1] === 'close' && args.length === 3) {
  if (process.env.FAKE_HERDR_CLOSE_FAIL) process.exit(1);
  console.log('{}');
} else if (args.length === 2 && args[1] === 'list' && ['workspace','agent'].includes(args[0])) {
  const kind = args[0] === 'workspace' ? 'workspaces' : 'agents';
  console.log(process.env[`FAKE_HERDR_${kind.toUpperCase()}`] ?? readFileSync(new URL(`./${kind}${process.env.FAKE_HERDR_SET === 'turns' ? '-turns' : ''}.json`, import.meta.url), 'utf8'));
} else process.exit(2);
