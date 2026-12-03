/** @returns {{via:'local'|'remote',origins:string[]}|null} */
export function classifyRequest({headers,port,remote}) {
  const localHosts=[`127.0.0.1:${port}`,`localhost:${port}`];
  if(localHosts.includes(headers.host)&&!Object.keys(headers).some(name=>name==='forwarded'||name.startsWith('x-forwarded-')||name.startsWith('tailscale-')))
    return {via:'local',origins:localHosts.map(host=>`http://${host}`)};
  if(remote&&headers.host===new URL(remote.origin).host&&!Object.hasOwn(headers,'tailscale-funnel-request')&&typeof headers['tailscale-user-login']==='string'&&remote.logins.includes(headers['tailscale-user-login'].toLowerCase()))
    return {via:'remote',origins:[remote.origin]};
  return null;
}

export function capabilities({via,mode,answersEnabled,localToken,registered}) {
  if(via==='local'){
    const write=Boolean(answersEnabled&&localToken);
    return {read:true,write,paneSend:write,permissionSend:write,runWork:write,operateMac:true,admin:localToken};
  }
  return {read:registered,write:Boolean(registered&&answersEnabled&&['answer','operate'].includes(mode)),paneSend:Boolean(registered&&answersEnabled&&mode==='operate'),permissionSend:Boolean(registered&&answersEnabled&&mode==='operate'),runWork:Boolean(registered&&answersEnabled&&mode==='operate'),operateMac:false,admin:false};
}

export const pairRequired={code:'pair_required',error:'このブラウザは登録されていません'};
export const remoteForbidden={code:'remote_forbidden',error:'この操作は Mac のボードで行ってください'};

// 診断に要求の値を含めず、理由ごとに抑制する。
export function createAccessLogger({now,log}) {
  const last=new Map();
  return ({headers,port,remote})=>{
    const reason=Object.hasOwn(headers,'tailscale-funnel-request')?'funnel':
      remote&&headers.host===new URL(remote.origin).host?'login':
      [`127.0.0.1:${port}`,`localhost:${port}`].includes(headers.host)?'relay':'host';
    if(now()-(last.get(reason)??-Infinity)<60000)return;
    last.set(reason,now());log(`${new Date(now()).toISOString()} access ${reason}`);
  };
}
