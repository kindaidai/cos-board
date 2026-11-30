// URL とキーの判断は入出力から分離する。
export const VALID_TICKET_KEY = /^[A-Z][A-Z0-9]{1,9}-[1-9]\d{0,6}$/;
export function validTicketBase(value) {
  if(typeof value!=='string'||!value.endsWith('/')||value.trim()!==value)return false;
  try {const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&!value.includes('?')&&!value.includes('#');}catch{return false;}
}
export function ticketFromBrief(text,area,base) {
  if(area==='個人'||!validTicketBase(base)||typeof text!=='string')return null;
  const lines=text.split(/\r?\n/);
  if(lines[0]!=='---')return null;
  const end=lines.indexOf('---',1);if(end<0)return null;
  for(let i=1;i<end;i++) {
    const match=/^jira:\s*(.*?)\s*$/.exec(lines[i]);
    if(!match)continue;
    const key=match[1].split('#')[0].trim();
    return VALID_TICKET_KEY.test(key)?{key,url:base+key}:null;
  }
  return null;
}
export function cardForTarget(body,cards) {
  const header=(body??'').split(/^##[ \t]+/m)[0];
  const target=/^- 対象:\s*(\S+)[ \t]*$/m.exec(header)?.[1];
  return cards.find(card=>card.id===target)??null;
}
export function ticketForTarget(body,cards) {
  return cardForTarget(body,cards)?.ticket??null;
}
