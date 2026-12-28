import {validParts} from './date.js';

/** brief.md の「## 依頼 N（日時）題」の節。題は任意。日時を読めない見出しも、依頼としては数える。 */
export function requestSections(text){
 const result=[];
 for(const section of text.split(/^## 依頼 /m).slice(1)){
  const heading=/^([1-9]\d*)(?=[（\s]|$)(?:（(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)）)?[^\r\n]*/.exec(section);
  if(!heading)continue;
  const [y,m,d,h,mi]=heading.slice(2).map(Number);
  const at=heading[2]&&validParts(y,m,d,h,mi)?new Date(y,m-1,d,h,mi).toISOString():null;
  result.push({number:Number(heading[1]),at,body:section.slice(heading[0].length)});
 }
 return result;
}
