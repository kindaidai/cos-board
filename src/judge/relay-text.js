const request=/[てで](?:ほしい|欲しい)(?![一-龠ァ-ヶ])|[てで](?:ください|下さい|もらえ|いただけ|いただき)|お願い/;
const strong=/(?<![A-Za-z0-9])CoS\s*(?:へ(?!の)|に(?!よ)|で(?![はの])|宛|が|から|側)|中継|(?:セッション|タスク|担当)を[^。、]{0,8}?(?:立て|起こし|作っ|起動し)て(?:ほしい|欲しい|ください|下さい|もらえ|いただ)/;
// 宛先の ID を書かずに、別の担当へ回すよう頼む言い方。
const handoff=/(?:別|ほか|他|新しい)の?(?:タスク|セッション|担当)[^。]{0,30}?(?:立て|起こし|作っ|起票|渡し|回し|引き継|振り分け|対応)|(?:タスク|セッション)(?:として|を|の)[^。、]{0,8}?(?:立て|起票)|担当に回して/;

export const hasRequestLanguage=text=>request.test(text);

export function mentionedIds(text,ids,self){
 const hints=[];
 for(const id of new Set(ids)){
  if(id===self||id==='cos'||!text.includes(id))continue;
  const word=new RegExp('(?<![A-Za-z0-9._/-])'+id.replaceAll('.','\\.')+'(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9])');
  if(word.test(text))hints.push(id);
 }
 return hints;
}

export function relayRequest(text,{self,ids,state}){
 if(!hasRequestLanguage(text))return null;
 const hints=mentionedIds(text,ids,self);
 return strong.test(text)||handoff.test(text)||(state!=='need-user'&&hints.length)?{hints}:null;
}
