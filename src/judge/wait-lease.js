import {validParts} from '../parse/date.js';

/** @returns {{state:'invalid',reason:string}} */
const invalid=reason=>({state:'invalid',reason});

/** @param {string} text
 * @returns {{state:'none'}|{state:'invalid',reason:string}|{until:number,label:string}} */
function readMark(text){
 const count=text.match(/次に見る[:：]/g)?.length??0;
 if(!count)return {state:'none'};
 if(count>1)return invalid('複数あります');
 const match=/次に見る[:：][ \u3000]*(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?![\d:：A-Za-z+.-])/.exec(text);
 if(!match)return invalid('形が違います');
 const [year,month,day,hour,minute]=match.slice(1).map(Number);
 if(!validParts(year,month,day,hour,minute))return invalid('日時として読めません');
 const until=new Date(year,month-1,day,hour,minute).getTime();
 return {until,label:`${match[2]}-${match[3]} ${match[4]}:${match[5]}`};
}

/** @param {{text:string,at:string|number,now:number,maxMs:number,graceMs:number,samePane?:boolean}} input
 * at は報告の時刻、now はミリ秒。報告時は主担当の pane との照合を省く。
 * @returns {{state:'none'}|{state:'invalid',reason:string}|{state:'active'|'lapsed',until:number,label:string}} */
export function judgeWaitLease({text,at,now,maxMs,graceMs,samePane=true}){
 const mark=readMark(text);
 if('state' in mark)return mark;
 const reportedAt=typeof at==='number'?at:Date.parse(at);
 if(mark.until<=reportedAt)return invalid('報告の時刻以前です');
 if(mark.until-reportedAt>maxMs)return invalid(`報告から ${maxMs/3600000} 時間より先です`);
 if(samePane===false)return invalid('報告した pane が今の主担当の pane と違います');
 return {...mark,state:now<=mark.until+graceMs?'active':'lapsed'};
}
