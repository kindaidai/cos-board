import {prUrlsIn, prFromUrl, prParts} from './pr.js';
import {firstCharacters} from './first-characters.js';
import { ANSWER, LIMITS } from '../contract.js';

// 公開時と表示時で同じ見出し範囲を使い、厳密さだけを呼び出し側で選ぶ。
// 記入例を件と読まないよう、コードブロックを除いてから読む。見えない文字だけの行は空とみなす。
function askSubject(text) {
  const header=text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[`~]*[ \t]*\r?$/gm,'').split(/^##[ \t]+/m)[0];
  const value=/^[ \t]*-[ \t]*件[ \t]*[:：][ \t]*(.*)$/m.exec(header)?.[1]?.trim()??'';
  return /[^\s\p{Cf}]/u.test(value)?value:null;
}
export function parseAskHeader(text) {
  const header=text.split(/^##[ \t]+/m)[0];
  const field=name=>new RegExp('^[ \t]*-[ \t]*'+name+'[ \t]*[:：][ \t]*(.*)$','m').exec(header)?.[1]?.trim();
  const kind=field('種類'), person=field('本人');
  return {subject:askSubject(text),form:kind==='作業'?'work':'question',paneOnly:person!==undefined,
    error:kind!==undefined&&!['作業','問い'].includes(kind)?'種類を読めません':person!==undefined&&person!=='pane'?'本人の指定を読めません':null};
}
export function parseAsk(text) {
  const {subject,form,paneOnly}=parseAskHeader(text);
  const title = /^#{1,6}\s+(.+)$/m.exec(text)?.[1].replace(/^ask\/\d+(?:\s*[:：]\s*|\s+)/, '').trim() ?? '';
  const heading = /^#{1,6}\s+.+$/m.exec(text);
  const section = (form==='work' ? /^## 作業[ \t]*\r?(?:\n|$)([\s\S]*?)(?=^#{1,2}\s|$(?![\s\S]))/m : /^## 問い[ \t]*\r?(?:\n|$)([\s\S]*?)(?=^#{1,2}\s|$(?![\s\S]))/m).exec(text)?.[1];
  const intro = heading ? text.slice(heading.index + heading[0].length).split(/^##\s/m)[0] : '';
  const paragraph = [];
  for (const line of intro.split(/\r?\n/)) {
    if (!line.trim() || /^\s*[|>]/.test(line)) {
      if (paragraph.length) break;
      continue;
    }
    paragraph.push(line);
  }
  const question = (section ?? (form==='work'?'':paragraph.join('\n'))).trim().split(/\r?\n\s*\r?\n/)[0] ?? '';
  const choices = /^## 選択肢\s*\r?\n([\s\S]*?)(?=^#{1,2}\s|$(?![\s\S]))/m.exec(text)?.[1] ?? '';
  const options = choices.split(/\r?\n/).flatMap(line => {
    const item = /^\s*(?:[-*+]\s+(.+)|(\d+\.\s+.+))$/.exec(line);
    return item ? [firstCharacters((item[1] ?? item[2]).replace(/\*\*/g, '').trim(),120)] : [];
  }).slice(0,6);
  const request = /^\s*[-*]\s*依頼(?:番号)?\s*[:：]\s*(\d+)/m.exec(text.split(/^##[ \t]+/m)[0]);
  return {subject,title:firstCharacters(title,LIMITS.titleChars),question:firstCharacters(question,LIMITS.questionChars),options:form==='work'?ANSWER.workOptions.map(o=>o.text):options,form,paneOnly,request:request ? Number(request[1]) : null};
}

// 1つの回答記法全体を検査し、壊れた範囲の一部だけを回答済みにしない。
function answerExpression(expression) {
  if (!expression.startsWith('ask/')) return null;
  const numbers = [];
  for (const item of expression.split(/[・、,]/)) {
    const match = /^\s*(?:ask\/)?(\d+)(?:\.md)?(?:\s*(?:[〜~\-]\s*(?:ask\/)?|から\s*ask\/)(\d+)(?:\.md)?)?\s*$/.exec(item);
    if (!match) return null;
    const first = Number(match[1]), last = match[2] === undefined ? first : Number(match[2]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null;
    if (match[2] !== undefined && (first < 1 || last > 99 || first > last)) return null;
    if (numbers.length + last - first + 1 > 100) return null;
    for (let number = first; number <= last; number++) numbers.push(number);
  }
  return numbers;
}

export function parseAnsweredAsks(text) {
  const numbers = new Set(), errors = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const heading = /^\s*#{1,6}\s+/.test(line);
    const content = line.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?[「『"“]*/, '');
    let cursor = 0, found = false;
    for (const marker of content.matchAll(/への答え/g)) {
      const prefix = content.slice(cursor, marker.index);
      const start = prefix.indexOf('ask/');
      if (start >= 0 && (heading || cursor + start === 0)) {
        const parsed = answerExpression(prefix.slice(start).trim());
        if (parsed) for (const number of parsed) {numbers.add(number); found = true;}
      }
      cursor = marker.index + marker[0].length;
    }
    if (!found && content.startsWith('ask/') && line.includes('への答え')) {
      errors.push({line:index + 1, message:'答えの番号を読めません'});
    }
  });
  return {numbers, errors};
}

export function answeredAskNumbers(text) {
  return parseAnsweredAsks(text).numbers;
}

export function directlyAnsweredAskNumbers(text) {
  const match = /^(ask\/[^\r\n]*?) の答えを pane で直接受けた/.exec(text);
  return new Set(match ? answerExpression(match[1]) ?? [] : []);
}

export function mergeAskPr(text) {
  if(parseAskHeader(text).form!=='work')return null;
  const title=text.split(/\r?\n/)[0].replace(/^#+\s+ask\/\d+\s+/, '');
  if(!title.startsWith('[マージ]'))return null;
  const urls=prUrlsIn(text), ref=/([^\s#]+)#([1-9]\d{0,6})(?!\d)/.exec(title);
  if(!ref)return urls[0]??null;
  const labels=urls.filter(url=>prFromUrl(url).label===ref[1]+'#'+ref[2]);
  if(labels.length)return labels.length===1?labels[0]:null;
  const numbers=urls.filter(url=>prParts(url).number===Number(ref[2]));
  return numbers.length===1?numbers[0]:null;
}

/** @param {import('../contract.js').AskFileSource} source */
export function askUsable(source){return source?.kind==='text'&&source.text.length>0;}

// PR 欄の代表 1 本とは別に、本人がマージする対象をすべて照合する。
export function mergeAskTargets(text) {
  const [first,...lines]=text.split(/\r?\n/);
  const title=first.replace(/^#{1,6}[ \t]+/,'').replace(/^ask\/\d+(?:\s*[:：]\s*|\s+)/,'').trim();
  if(!title.startsWith('[マージ]')||parseAskHeader(text).form!=='work')return [];
  const parts=[title];
  let active=false;
  for(const line of lines){
    if(/^#{1,2}\s/.test(line))active=/^##\s+(作業|手順)\s*#*\s*$/.test(line);
    else if(active)parts.push(line);
  }
  const scope=parts.join('\n');
  // 取得済みの状態は元の URL をキーにしている。
  const byPath=new Map();
  for(const url of prUrlsIn(scope)){
    const key=url.toLowerCase();
    if(!byPath.has(key))byPath.set(key,url);
  }
  if(!byPath.size||byPath.size>LIMITS.mergeTargets)return [];
  // 表示用の抽出が前後の文字で除いた PR を、確認済みとして扱わない。
  const candidates=new Set();
  for(const [path] of scope.matchAll(/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+/gi))
    candidates.add('https://'+path.toLowerCase());
  if(candidates.size!==byPath.size||[...candidates].some(url=>!byPath.has(url)))return [];
  const refs=title.toLowerCase().replace(/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+(?:\/files)?(?:\?[^\s#→]*)?#[\w.-]+/g,'');
  if(refs.includes('→')&&refs.split('→').some(part=>!/#\d+/.test(part)))return [];
  const targets=[...byPath.keys()].map(prParts);
  let previous;
  for(const [,owner,repo,n] of refs.matchAll(/(?:([\w.-]+)\/)?([\w.-]+)?#(\d+)/g)){
    const matches=targets.filter(p=>String(p.number)===n&&(!owner||owner===p.owner)&&(!repo||repo===p.repo));
    if(!repo&&previous){
      if(!matches.some(p=>p.owner===previous.owner&&p.repo===previous.repo))return [];
    }else{
      if(matches.length!==1)return [];
      previous=matches[0];
    }
  }
  return [...byPath.values()].sort();
}
