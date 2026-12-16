/** @typedef {import('../src/contract.js').TaskTimeline} TaskTimeline */
/** @typedef {import('../src/contract.js').TimelineState} TimelineState */
/** @typedef {{x:number,w:number,state:TimelineState}} BandRect */
/** @typedef {{x:number,kind:'report'|'note'|'done'}} BandTick */
/** @typedef {{time:string,state:string,stateLabel:string,text:string}} EventView */
/** @typedef {{state:'ok'|'blank'|'empty'|'unreadable'|'missing',message:string,minutes:number,rects:BandRect[],ticks:BandTick[],hourLines:number[],
 *   shares:{state:string,label:string,minutes:number}[],totals:string,events:EventView[],eventsMessage:string,notes:string[]}} BandView */
/** @typedef {{generatedAt:string,windowHours:number}} TimeWindow */

const minute=60000,hour=60*minute;
const labels={claude:'Claude の番',you:'あなた待ち',external:'外部待ち',done:'完了'};
const events={working:'作業中','need-user':'あなた待ち','need-external':'外部待ち',done:'完了',note:'メモ'};
const messages={missing:'履歴を取れません',unreadable:'報告の記録を読めません',
  empty:'まだ報告がありません',blank:'この時間の記録はありません',ok:''};
const japan={timeZone:'Asia/Tokyo'};
const time=new Intl.DateTimeFormat('ja-JP',{...japan,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const date=new Intl.DateTimeFormat('ja-JP',{...japan,year:'numeric',month:'numeric',day:'numeric'});
const rounded=ms=>Math.round(ms/6000)/10;

function scale({generatedAt,windowHours}){
  const end=Date.parse(generatedAt),start=end-windowHours*hour;
  const position=at=>rounded(at-start);
  const hours=[];
  for(let at=Math.ceil(start/hour)*hour;at<=end;at+=hour)hours.push(at);
  return {start,end,minutes:windowHours*60,position,hours};
}

/** @param {TimeWindow} window @returns {{minutes:number,labels:{x:number,text:string}[]}} */
export function axisView(window){
  const {minutes,hours,position}=scale(window);
  const labels=hours.map(at=>({x:position(at),text:time.format(at)}))
    .filter(label=>minutes<=360||Number(label.text.slice(0,2))%2===0);
  return {minutes,labels};
}

function duration(ms){
  if(ms<minute)return '1 分未満';
  const m=Math.round(ms/minute);
  if(m<60)return m+' 分';
  return Math.floor(m/60)+' 時間'+(m%60?' '+m%60+' 分':'');
}

function intervals(segments,{start,end,position,minutes}){
  const rects=[],waiting=[],lengths=new Map();
  for(const segment of segments){
    const from=Math.max(start,Date.parse(segment.from));
    const length=Math.min(end,Date.parse(segment.to))-from;
    if(length<=0)continue;
    const {state}=segment;
    lengths.set(state,(lengths.get(state)??0)+length);
    const x=position(from),w=rounded(length);
    // ごく短い待ちも見えるようにし、集計には実時間を使う。
    if(state==='you')waiting.push({x:Math.min(x,minutes-2),w:Math.max(2,w),state});
    else rects.push({x,w,state});
  }
  const shares=Object.entries(labels).filter(([state])=>lengths.has(state))
    .map(([state,label])=>({state,label,minutes:Math.round(lengths.get(state)/minute)}));
  const totals=shares.map(s=>s.label+' '+duration(lengths.get(s.state))).join(' · ');
  return {rects:rects.concat(waiting),shares,totals};
}

function status(task,rects,ticks){
  if(task.reports==='unreadable'&&!rects.length)return 'unreadable';
  if(task.reports==='none'&&!rects.length)return 'empty';
  return rects.length||ticks.length?'ok':'blank';
}

/** @param {TaskTimeline|undefined} task @param {TimeWindow} window @returns {BandView} */
export function bandView(task,window){
  if(!task)return {
    state:'missing',message:messages.missing,minutes:window.windowHours*60,
    rects:[],ticks:[],hourLines:[],shares:[],totals:'',events:[],eventsMessage:messages.missing,notes:[],
  };
  const range=scale(window);
  const {minutes,start,end,hours,position}=range;
  const inside=({at})=>Date.parse(at)>=start&&Date.parse(at)<=end;
  const {rects,shares,totals}=intervals(task.segments,range);
  const ticks=task.marks.filter(inside).map(({at,kind})=>({x:position(Date.parse(at)),kind}));
  const state=status(task,rects,ticks);
  const notes=[];
  if(task.reports==='unreadable'&&rects.length)notes.push(messages.unreadable);
  if(task.unreadable)notes.push('読めない行 '+task.unreadable);
  if(task.asksPartial)notes.push('問いの記録の一部を読めません');
  const today=date.format(end);
  const items=task.events.filter(inside).map(({at,state,text})=>{
    const ms=Date.parse(at),day=date.format(ms);
    const prefix=day===today?'':day.slice(day.indexOf('/')+1)+' ';
    return {time:prefix+time.format(ms),state,stateLabel:events[state],text};
  });
  const eventsMessage=task.reports==='unreadable'?messages.unreadable:'この時間の報告はありません';
  return {state,message:messages[state],minutes,rects,ticks,hourLines:hours.map(position),
    shares,totals,events:items,eventsMessage,notes};
}
