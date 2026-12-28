import {REPORT,VALID_ID} from '../contract.js';
import {mentionedIds} from './relay-text.js';

export function judgeWaitPeer({report,self,tasks,archive,now,limit}){
 const current=new Map(tasks.map(task=>[task.id,task]));
 const movedAt=archive?.ok?archive.movedAt??{}:{};
 const ids=[...current.keys(),...Object.keys(movedAt)].filter(id=>VALID_ID.test(id));
 const at=Date.parse(report.at),elapsed=now-at,peers=[];
 const sinceReport=value=>{
  const time=Date.parse(value);
  return at<time&&time<=now;
 };
 for(const id of mentionedIds(report.text,ids,self)){
  const task=current.get(id);
  if(!task){
   if(sinceReport(movedAt[id]))peers.push({id,cause:'archived'});
   continue;
  }
  if(task.draft||task.resident||!task.reportsReadable)continue;
  const after=task.reports.filter(r=>r.state!==REPORT.NOTE&&sinceReport(r.at));
  if(after.some(r=>r.state===REPORT.DONE))peers.push({id,cause:'done'});
  else if(elapsed>limit&&after.length)peers.push({id,cause:'active'});
 }
 return peers.length?{peers,hours:Math.floor(elapsed/3600000)}:null;
}
