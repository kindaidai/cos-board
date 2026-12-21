import {COLUMN,LIMITS,REPORT} from '../contract.js';
import {parseReportLog} from '../parse/report-log.js';

const visible=new Set([COLUMN.WORKING,COLUMN.USER,COLUMN.EXTERNAL,COLUMN.RESIDENT,COLUMN.LOST]);
const states={working:'claude','need-user':'you','need-external':'external',done:'done'};
const iso=ms=>new Date(ms).toISOString();

/** @param {import('../contract.js').Board} board @returns {string[]} */
export function timelineTaskIds(board){
  return board.columns.filter(c=>visible.has(c.key))
    .flatMap(c=>c.cards.filter(card=>card.kind==='task').map(card=>card.id));
}

function addQuestions(changes,records){
  let partial=Boolean(records.errors?.length);
  for(const {open,answer,error,ambiguous} of records){
    const start=Date.parse(open?.at);
    const end=answer?Date.parse(answer.at):Infinity;
    if(error||ambiguous||!Number.isFinite(start)||Number.isNaN(end)){
      partial=true;
      continue;
    }
    if(end<=start)continue;
    changes.push({at:start,delta:1});
    if(answer)changes.push({at:end,delta:-1});
  }
  return partial;
}

// 同時刻の変化をまとめ、問いの間も最後の報告を更新し続ける。
function sweep(changes,start,end){
  changes.sort((a,b)=>a.at-b.at||(a.report?.seq??0)-(b.report?.seq??0));
  const segments=[],inside=[];
  let last=null,open=0,from=start,state=null;
  for(let i=0;i<changes.length;){
    const at=changes[i].at;
    if(at>end)break;
    const previousOpen=open;
    let reported=false;
    do {
      const {report,delta}=changes[i++];
      if(report){
        if(at>=start)inside.push(report);
        if(report.state!==REPORT.NOTE){
          last=states[report.state];
          reported=true;
        }
      }else open+=delta;
    }while(changes[i]?.at===at);
    // 最後の回答と同時刻の状態報告はそのまま採用する。
    if(previousOpen>0&&open===0&&!reported&&last==='you')last='claude';
    const next=open?'you':last;
    if(next===state)continue;
    if(state&&at>from)segments.push({from:iso(from),to:iso(at),state});
    from=Math.max(start,at);
    state=next;
  }
  if(state&&from<end)segments.push({from:iso(from),to:iso(end),state});
  return {segments,inside};
}

function excerpt(text){
  if(text.length<=LIMITS.timelineTextChars)return text;
  let count=0,offset=0;
  for(const char of text){
    if(count++===LIMITS.timelineTextChars)return text.slice(0,offset)+'…';
    offset+=char.length;
  }
  return text;
}

function taskTimeline(id,{report,records=[]},start,end){
  const {value,errors}=parseReportLog(report?.kind==='text'?report.text:'');
  const failed=report&&report.kind!=='text'&&report.kind!=='missing';
  const reports=value.length?'ok':failed||errors.length?'unreadable':'none';
  const changes=value.map(report=>({at:Date.parse(report.at),report}));
  const asksPartial=addQuestions(changes,records);
  const {segments,inside}=sweep(changes,start,end);
  const marks=inside.slice(-LIMITS.timelineMarks).map(({at,state})=>({
    at,kind:state===REPORT.NOTE||state===REPORT.DONE?state:'report',
  }));
  const events=inside.slice(-LIMITS.timelineEvents).reverse().map(({at,request,state,text})=>({
    at,request,state,text:excerpt(text),
  }));
  return {id,reports,segments,marks,events,unreadable:errors.length,asksPartial};
}

/** @typedef {{open?:{at:string}|null,answer?:{at:string}|null,ambiguous?:boolean,error?:string|null}} AskRecord */
/** @typedef {{report?:{kind:string,text?:string},records?:AskRecord[]&{errors?:string[]}}} TaskSource */
/**
 * @param {{tasks:Record<string,TaskSource>|null,ids:string[],now:Date,hours?:number}} input
 * @returns {import('../contract.js').Timeline}
 */
export function buildTimeline({tasks,ids,now,hours=LIMITS.timelineHoursDefault}){
  const start=+now-hours*3600000;
  return {generatedAt:now.toISOString(),windowStart:iso(start),hours,
    tasks:tasks?ids.map(id=>taskTimeline(id,tasks[id]??{},start,+now)):[]};
}
