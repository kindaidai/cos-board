import { execFile } from 'node:child_process';
import { VALID_WORKSPACE, VALID_PANE } from '../contract.js';

const oneLine = text => String(text).replace(/[\r\n]+/g, ' ').trim();
export function createHerdr({path = 'herdr', env = process.env, timeoutMs = 2000} = {}) {
  const run = (args, timeout = timeoutMs) => new Promise(resolve => {
    execFile(path, args, {encoding:'utf8', env, timeout, killSignal:'SIGKILL', maxBuffer:4 * 1024 * 1024}, (error, stdout, stderr) => {
      if (error) resolve({ok:false, reason:oneLine(`${args.join(' ')}: ${error.killed ? 'タイムアウト' : error.code} ${stderr || stdout || error.message}`)});
      else resolve({ok:true, stdout});
    });
  });
  const pane=id=>{if(typeof id!=='string'||!VALID_PANE.test(id))throw Error('pane ID が不正です');};
  const json=async(args,id)=>{const result=await run(args);try{const data=JSON.parse(result.stdout);return result.ok&&data?.id===id&&!data.error?{ok:true,data}:{ok:false};}catch{return {ok:false};}};
  const input=(args,id)=>new Promise(resolve=>execFile(path,args,{encoding:'utf8',env,timeout:timeoutMs,killSignal:'SIGKILL',maxBuffer:4*1024*1024},(error,stdout)=>{
    const unknown=()=>resolve({ok:false,sent:null});if(error?.killed||error?.signal)return unknown();
    // 0.9.5 の pane run / send-keys は、成功で何も出さずに 0、断りは id が cli:request の JSON で終わる。
    if(!error&&stdout.trim()==='')return resolve({ok:true,sent:true});
    let data;try{data=JSON.parse(stdout);}catch{return unknown();}if(data?.id!==id&&data?.id!=='cli:request')return unknown();
    if(data.error&&['pane_not_found','agent_not_found','invalid_key','invalid_argument'].includes(data.error.code))return resolve({ok:false,sent:false});
    if(!error&&!data.error&&data.id===id&&data.result&&typeof data.result==='object'&&!Array.isArray(data.result))return resolve({ok:true,sent:true});return unknown();
  }));
  return {
    tabCreate(workspaceId){if(typeof workspaceId!=='string'||!VALID_WORKSPACE.test(workspaceId))throw Error('workspace ID が不正です');return json(['tab','create','--workspace',workspaceId,'--no-focus'],'cli:tab:create').then(r=>{const pane=r.data?.result?.root_pane;return r.ok&&pane?.workspace_id===workspaceId&&typeof pane.pane_id==='string'&&VALID_PANE.test(pane.pane_id)?{ok:true,paneId:pane.pane_id,workspaceId}:{ok:false};});},
    paneRun(paneId,line){pane(paneId);if(typeof line!=='string'||!(/^[A-Za-z0-9_.\/-]+ [A-Za-z0-9_.\/-]+ [A-Za-z0-9_.\/-]+ [A-Za-z0-9._-]+$/).test(line))throw Error('実行役の行が不正です');return input(['pane','run',paneId,line],'cli:pane:run');},
    paneRead(paneId,{lines=30}={}){pane(paneId);if(!Number.isInteger(lines)||lines<1||lines>200)throw Error('行数が不正です');return run(['pane','read',paneId,'--source','recent-unwrapped','--lines',String(lines),'--format','text']);},
    paneClose(paneId){pane(paneId);return json(['pane','close',paneId],'cli:pane:close').then(r=>({ok:r.ok}));},
    agentGet(paneId){pane(paneId);return json(['agent','get',paneId],'cli:agent:get').then(r=>r.ok&&r.data.result?.agent?.pane_id===paneId?{ok:true,agent:r.data.result.agent}:{ok:false});},
    agentWait(paneId){pane(paneId);return run(['agent','wait',paneId,'--until','working','--until','idle','--until','done','--timeout','5000'],6000);},
    sendKey(paneId,key){pane(paneId);if(typeof key!=='string'||!(/^[1-9]$/).test(key))throw Error('番号が不正です');return input(['pane','send-keys',paneId,key],'cli:pane:send-keys');},
    prompt(paneId,text) {
      if(typeof paneId!=='string'||!VALID_PANE.test(paneId))throw Error('pane ID が不正です');
      if(typeof text!=='string'||!text||[...text].length>4000||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(text)||text.startsWith('-'))throw Error('打ち込む文が不正です');
      return new Promise(resolve=>execFile(path,['agent','prompt',paneId,text,'--wait','--until','working','--until','blocked'],{encoding:'utf8',env,timeout:8000,killSignal:'SIGKILL',maxBuffer:4*1024*1024},(error,stdout)=>{
        const unknown=()=>resolve({ok:false,sent:null,code:'unknown',reason:'打ち込めたか分かりません。場所を開いて確かめてください'});
        if(error?.killed||error?.signal)return unknown();
        let data;try{data=JSON.parse(stdout);}catch{return unknown();}
        if(data?.id!=='cli:agent:prompt')return unknown();
        const code=data.error?.code;
        if(['agent_blocked','agent_not_ready','agent_not_found'].includes(code))return resolve({ok:false,sent:false,code,reason:'Herdr が入力を断りました: '+code});
        const agent=data.result?.agent;
        if(!error&&!data.error&&agent?.pane_id===paneId&&typeof agent.agent_status==='string')return resolve({ok:true,moved:['working','blocked'].includes(agent.agent_status)});
        return unknown();
      }));
    },
    async notify({title,body,sound}) {
      const clean=(value,limit)=>[...String(value??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ')].slice(0,limit).join('');
      title=clean(title,80);body=clean(body,200);
      if(!title.trim())throw new Error('通知の題が空です');
      if(!['none','done','request'].includes(sound))throw new Error('通知の音が不正です');
      const result=await run(['notification','show',title,'--body',body,'--sound',sound]);
      if(!result.ok)return {ok:false,reason:result.reason.includes('タイムアウト')?'通知コマンドがタイムアウトしました':'通知コマンドの実行に失敗しました'};
      try {
        const response=JSON.parse(result.stdout)?.result;
        return response?.shown===true?{ok:true}:{ok:false,reason:typeof response?.reason==='string'?response.reason:'通知の応答を解釈できません'};
      } catch {return {ok:false,reason:'通知の応答を解釈できません'};}
    },
    list(kind) {
      if (!['workspace','agent'].includes(kind)) throw new Error('一覧の種類が不正です');
      return run([kind, 'list']);
    },
    read(paneId, {lines = 40} = {}) {
      if (typeof paneId !== 'string' || !VALID_PANE.test(paneId)) throw new Error('pane ID が不正です');
      if (!Number.isInteger(lines) || lines < 1 || lines > 200) throw new Error('行数が不正です');
      return run(['agent','read',paneId,'--source','visible','--lines',String(lines),'--format','text'], Math.min(timeoutMs,1500));
    },
    focus(id) {
      if (typeof id !== 'string' || !VALID_WORKSPACE.test(id)) throw new Error('workspace ID が不正です');
      return run(['workspace', 'focus', id]);
    },
    focusPane(id) {
      if (typeof id !== 'string' || !VALID_PANE.test(id)) throw new Error('pane ID が不正です');
      return run(['agent', 'focus', id]);
    },
    close(id) {
      if (typeof id !== 'string' || !VALID_WORKSPACE.test(id)) throw new Error('workspace ID が不正です');
      return run(['workspace', 'close', id]);
    },
  };
}
