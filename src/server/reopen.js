import {cleanOpenFiles,openWithToken} from '../io/open-board.js';
import {checkPostHeaders,readJson} from './json.js';
import {remoteForbidden} from './access.js';

export function createReopener({directory,answers,now,log,cleanupDelay=5000,commandTimeout=5000}) {
  const controller=new AbortController();
  let opening=false,lastStarted=-Infinity;
  return {
    close:()=>controller.abort(),
    async request({req,res,access,port,send}) {
      if(access.via!=='local'||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return send(res,403,remoteForbidden);
      if(!answers?.enabled||!answers.token)return send(res,404,{error:'見つかりません'});
      if(checkPostHeaders({req,res,access,send})!==true)return;
      const body=await readJson({req,res,send,limit:256});if(!body)return;
      const {input}=body;
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)return send(res,400,{error:'空のオブジェクトが必要です'});
      if(opening)return send(res,409,{error:'ブラウザを開いている最中です'});
      if(now()-lastStarted<5000)return send(res,429,{error:'5秒待ってから開き直してください'});
      opening=true;lastStarted=now();
      let opened=false;
      try {
        const info=await cleanOpenFiles(directory,port,()=>log('一時HTMLを削除できませんでした'));
        if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==process.getuid())throw new Error('unsafe state directory');
        await openWithToken({directory,url:`http://127.0.0.1:${port}`,token:answers.token,signal:controller.signal,cleanupDelay,commandTimeout,killSignal:'SIGKILL',
          onOpened:()=>{opened=true;opening=false;send(res,202,{ok:true});},
          onCleanupError:()=>log('一時HTMLを削除できませんでした')});
      } catch {
        if(!opened){log('ブラウザを開けませんでした');send(res,502,{error:'ブラウザを開けませんでした'});}
      } finally {if(!opened)opening=false;}
    },
  };
}
