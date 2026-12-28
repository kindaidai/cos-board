import {REPORT} from '../contract.js';
import {mentionedIds} from './relay-text.js';

export function judgeWaitPeer({report,self,tasks,archive,now,limit}){
 const current=new Map(tasks.map(task=>[task.id,task]));
 const ids=[...current.keys(),...(archive?.ok?archive.ids:[])];
 const at=Date.parse(report.at),elapsed=now-at,peers=[];
 for(const id of mentionedIds(report.text,ids,self)){
  const task=current.get(id);
  if(!task){
   if(Date.parse(archive.movedAt?.[id])>at)peers.push({id,cause:'archived'});
   continue;
  }
  if(task.draft||task.resident||!task.reportsReadable)continue;
  const after=task.reports.filter(r=>r.state!==REPORT.NOTE&&Date.parse(r.at)>at);
  if(after.some(r=>r.state===REPORT.DONE))peers.push({id,cause:'done'});
  else if(elapsed>limit&&after.length)peers.push({id,cause:'active'});
 }
 return peers.length?{peers,hours:Math.floor(elapsed/3600000)}:null;
}
