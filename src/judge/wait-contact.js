import {referencedAsks} from './current-request.js';

const name=/[\p{Script=Han}々ァ-ヶーA-Za-z0-9_][ \u3000]?さん/gu;
const exclude=/(?:皆|みな|お客|お子)さん/g;
const recipient=/^(?:へ|宛|に(?:は|も)?(?:返信|返事|報告|連絡|知らせ|お知らせ|伝え|送|共有))/;
const waiting=/(?:返事|返信|回答|連絡|承認|approve|レビュー|確認|対応|判断)(?:を|が|の)?\s*待|届(?:く|いたら)/i;
const optOutPattern=/人待ちなし|人へ?の?待ちは?(?:なし|無し|ない|無い)/;
const permalink=/https:\/\/[a-z0-9-]+\.slack\.com\/archives\/[A-Z0-9]+\/p(\d{16})(?!\d)/g;

export function waitContact(text){
 const body=text.replace(exclude,''),names=[...body.matchAll(name)];
 const person=names.length>0&&(waiting.test(text)||names.some(m=>!recipient.test(body.slice(m.index+m[0].length))));
 const slack=[...text.matchAll(permalink)].map(m=>new Date(Number(m[1])/1000).toISOString());
 return {person,optOut:optOutPattern.test(text),slack,asks:[...new Set(referencedAsks({text}))]};
}

/** @param {import('../contract.js').CheckAnswerRecord|undefined} record */
export function askEvidence(record){
 const answer=record?.answer;
 if(record?.error||!answer||answer.withdrawn||answer.auto||answer.choice==null)return null;
 const choice=answer.choiceText??'';
 if(choice.startsWith('まだ待つ')||(choice.startsWith('自分で伝える')&&answer.note?.trim()))return answer.at??null;
 return null;
}

export function judgeWaitContact({text,records=[],now,limit}){
 const {person,optOut,slack,asks}=waitContact(text);
 if(!person||optOut)return null;
 const times=[...slack,...asks.map(number=>askEvidence(records.find(r=>r.number===number)))];
 const latest=Math.max(...times.filter(t=>t!=null).map(Date.parse).filter(at=>at<=now));
 if(!Number.isFinite(latest))return {kind:'wait-unasked'};
 return now-latest>limit?{kind:'wait-overdue',hours:Math.floor((now-latest)/3600000)}:null;
}
