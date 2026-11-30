import { LIMITS } from '../contract.js';

export function parseAsk(text) {
  const title = /^#{1,6}\s+(.+)$/m.exec(text)?.[1].replace(/^ask\/\d+(?:\s*[:：]\s*|\s+)/, '').trim() ?? '';
  const heading = /^#{1,6}\s+.+$/m.exec(text);
  const section = /^## 問い[ \t]*\r?(?:\n|$)([\s\S]*?)(?=^#{1,2}\s|$(?![\s\S]))/m.exec(text)?.[1];
  const intro = heading ? text.slice(heading.index + heading[0].length).split(/^##\s/m)[0] : '';
  const paragraph = [];
  for (const line of intro.split(/\r?\n/)) {
    if (!line.trim() || /^\s*[|>]/.test(line)) {
      if (paragraph.length) break;
      continue;
    }
    paragraph.push(line);
  }
  const question = (section ?? paragraph.join('\n')).trim().split(/\r?\n\s*\r?\n/)[0] ?? '';
  const choices = /^## 選択肢\s*\r?\n([\s\S]*?)(?=^#{1,2}\s|$(?![\s\S]))/m.exec(text)?.[1] ?? '';
  const options = choices.split(/\r?\n/).flatMap(line => {
    const item = /^\s*(?:[-*+]\s+(.+)|(\d+\.\s+.+))$/.exec(line);
    return item ? [(item[1] ?? item[2]).replace(/\*\*/g, '').trim().slice(0,120)] : [];
  }).slice(0,6);
  const request = /^\s*[-*]\s*依頼(?:番号)?\s*[:：]\s*(\d+)/m.exec(text.split(/^##[ \t]+/m)[0]);
  return {title:title.slice(0,LIMITS.titleChars),question:question.slice(0,LIMITS.questionChars),options,request:request ? Number(request[1]) : null};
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
