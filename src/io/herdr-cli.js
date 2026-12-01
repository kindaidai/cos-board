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
  return {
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
