import {ANSWER} from '../contract.js';

const askReference=/(?<![A-Za-z0-9_./-])ask\/(\d+)(?:\.md)?/g;
const name=/[\p{Script=Han}々ァ-ヶーA-Za-z0-9_][ \u3000]?さん/gu;
const exclude=/(?:皆|みな|お客|お子)さん/g;
const recipient=/^(?:へ|宛|に(?:は|も)?(?:返信|返事|報告|連絡|知らせ|お知らせ|伝え|送|共有|メール|通知|案内))/;
const waiting=/(?:返事|返信|回答|連絡|承認|approve|レビュー|確認|対応|判断)(?:を|が|の)?\s*待|届(?:く|いたら)/i;
const optOutPattern=/人待ちなし|人へ?の?待ちは?(?:なし|無し|ない|無い)/;
const permalink=/https:\/\/[a-z0-9-]+\.slack\.com\/archives\/[A-Z0-9]+\/p(\d{16})(?!\d)/g;

export function waitContact(text){
 const body=text.replace(exclude,''),names=[...body.matchAll(name)];
 const person=names.length>0&&(waiting.test(text)||names.some(m=>!recipient.test(body.slice(m.index+m[0].length))));
 const slack=[...text.matchAll(permalink)].map(m=>new Date(Number(m[1])/1000).toISOString());
 const asks=[...new Set([...text.matchAll(askReference)].map(m=>Number(m[1])))];
 return {person,optOut:optOutPattern.test(text),slack,asks};
}

const selfTellName=/^自分で伝える(?=$|[（(:：\s])/;
const ACT='(?:(?:'+ANSWER.selfActors.join('|')+')(?:が|から)|自分で)';
// 「連絡先」「連絡を待つ」「伝える必要はない」は、相手に伝える動きではない。
const TELL='(?:頼[むみん]|伝え(?!る必要|な|ず)|連絡(?!先|を?待)|話[すし]|聞[くい])';
const SEND='(?:送[るりっ]|返[すし])';
const startsWithActor=new RegExp('^(?:[^。:：]{0,20}(?:さん|人)に)?'+ACT);
const tell=new RegExp(ACT+'[^。:：]*?'+TELL+'|口頭[^。:：]*?'+TELL);
const send=new RegExp(ACT+'[^。:：]*?'+SEND);
const sendTo=new RegExp(ACT+'[^。:：]*?(?:さん|人)に[^。:：]*?'+SEND);

export function selfTellOption(text){
 if(selfTellName.test(text))return false;
 // 名前の途中の括弧（「自分で（Slack で）頼む」）は補足として外し、最後の括弧から後ろは説明とみなす。
 const label=text.replace(/[（(][^（()）]*[）)](?=[^\s:：（(])/g,'').split(/[:：（(]|\s[—-]\s/)[0];
 // 「山本さんにだけ送る」のような送信案は、説明に本人の別の連絡があっても止めない。
 // 「送らない」「送らず」は説明に本人の行動が書かれるため全文を見る。
 return (startsWithActor.test(label)&&(tell.test(label)||sendTo.test(label)))
  ||(/^送ら(?:ない|ず)/.test(label)&&(tell.test(text)||send.test(text)))
  ||/^自分で送[るりっ]/.test(label);
}

const unreadable=record=>record?.error||record?.ambiguous;

/** @param {import('../contract.js').CheckAnswerRecord|undefined} record */
export function askEvidence(record){
 const answer=record?.answer;
 if(unreadable(record)||!answer||answer.withdrawn||answer.auto||answer.choice==null)return null;
 const choice=answer.choiceText??'';
 if(/^まだ待つ(?=$|[（(:：\s])/.test(choice)||(selfTellName.test(choice)&&answer.note?.trim()))return answer.at??null;
 return null;
}

export function judgeWaitContact({text,records=[],now,limit}){
 const {person,optOut,slack,asks}=waitContact(text);
 if(!person||optOut)return null;
 const referenced=asks.map(number=>records.find(r=>r.number===number));
 const times=[...slack,...referenced.map(askEvidence)];
 const latest=Math.max(...times.filter(t=>t!=null).map(Date.parse).filter(at=>at<=now));
 if(!Number.isFinite(latest)){
  if(asks.length&&(records.errors?.length||referenced.some(unreadable)))return null;
  return {kind:'wait-unasked'};
 }
 return now-latest>limit?{kind:'wait-overdue',hours:Math.floor((now-latest)/3600000)}:null;
}
