export function checkPostHeaders({req,res,access,send}) {
  if(!access.origins.includes(req.headers.origin))return send(res,403,{error:'Origin が不正です'});
  if(req.headers['sec-fetch-site']!==undefined&&req.headers['sec-fetch-site']!=='same-origin')return send(res,403,{error:'Sec-Fetch-Site が不正です'});
  if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return send(res,400,{error:'application/json が必要です'});
  return true;
}
export async function readJson({req,res,send,limit}) {
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>limit)return send(res,400,{error:'本文が大きすぎます'});chunks.push(chunk);}
  try{return {input:JSON.parse(Buffer.concat(chunks).toString('utf8'))};}catch{return send(res,400,{error:'JSON が不正です'});}
}

