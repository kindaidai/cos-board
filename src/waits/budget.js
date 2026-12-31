import {WAITS} from '../contract.js';

const key=r=>r.kind+':'+r.id;
const pad=n=>String(n).padStart(2,'0');
const date=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
const stamp=d=>date(d).slice(5)+' '+pad(d.getHours())+':'+pad(d.getMinutes());
const rank=r=>['high','mid','low'].indexOf(r.impact??'mid');
const order=r=>['wait-met','pr-no-reviewer','wait-stale','pr-idle'].indexOf(r.kind);
function group(r){
  if(r.origin==='import')return 'import';
  if(['wait-stale','pr-idle','pr-no-reviewer'].includes(r.kind))return 'fresh';
  return 'direct';
}
const priority=r=>['direct','fresh','import'].indexOf(group(r));
/** @param {import('../contract.js').WaitRow[]} rows */
export function sorted(rows){
  return rows.toSorted((a,b)=>priority(a)-priority(b)||rank(a)-rank(b)||order(a)-order(b)||a.time-b.time);
}

export function select(input,{now,local=t=>new Date(t),shown={},limits=WAITS,errors=[]}){
  const d=new Date(local(now)),hour=d.getHours();
  const quiet=hour>=limits.quietFrom || hour<limits.quietTo;
  if(hour<limits.quietTo)d.setDate(d.getDate()-1);
  const day=date(d);
  const counts=shown.day===day?{...shown.counts}:{fresh:0,import:0};
  const previous=new Set(shown.visible);
  const rows=[],visible=[],queued={};
  let active= input.filter(r=>previous.has(key(r)) && group(r)==='import').length;
  let imports=0,fresh=0,oldest=Infinity,limited=false;
  for(const r of sorted(input)){
    const id=key(r),bucket=group(r),known=previous.has(id);
    const hidden=quiet && !(r.datetime && r.kind==='wait-met') && r.kind!=='check-error';
    if(!known && (errors.length || hidden))continue;
    if(!known && bucket!=='direct'){
      const start=shown.queued?.[id]??now;
      const expired=bucket==='fresh' && now-start>=limits.queueMaxMs;
      if(!expired && (counts[bucket]>=limits[bucket+'Daily'] || (bucket==='import' && active>=limits.importVisible))){
        queued[id]=start;
        oldest=Math.min(oldest,r.time);
        if(bucket==='import')imports++;
        else fresh++;
        continue;
      }
      if(!expired)counts[bucket]++;
      if(bucket==='import')active++;
    }
    visible.push(id);
    if(!hidden){
      rows.push(r);
      if(bucket!=='direct')limited=true;
    }
  }
  if(errors.length)rows.unshift({kind:'check-error',id:'waits-log',message:errors.map(n=>'L'+n).join(' ')});
  else if(limited && imports+fresh && !quiet)rows.push({kind:'waits-queue',id:day,
    message:'順番待ち '+(imports+fresh)+' 件（移し替え '+imports+'・新しい分 '+fresh+'）。いちばん古い時機は '+stamp(local(oldest))});
  return {rows,shown:{day,counts,visible,queued:{...(quiet||errors.length?shown.queued:{}),...queued}}};
}
