import {REPORT} from '../contract.js';

export function slackMentions(record){
  const ts=/\d+\.\d+$/.exec(record.id)?.[0],tokens=[ts,ts?.replace('.',''),record.url].filter(Boolean);
  return text=>tokens.some(token=>text?.includes(token));
}

export function slackReports(record,tasks,mentions=slackMentions(record)){
  return tasks.flatMap(task=>(task.reports??[])
    .filter(report=>[REPORT.USER,REPORT.EXTERNAL,REPORT.DONE].includes(report.state)&&mentions(report.text))
    .map(report=>({id:task.id,report})));
}
