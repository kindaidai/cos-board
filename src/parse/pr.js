// 入力の形を限定し、正規化によって別のホストやパスを受け入れない。
const path = String.raw`https://github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)/((?!\.{1,2}/)[A-Za-z0-9_.-]+)/pull/`;
const basePattern = new RegExp(`^${path}$`);
const urlPattern = new RegExp(`^${path}([1-9]\\d{0,6})$`);
const reportPattern = new RegExp(`(?<![A-Za-z0-9_:/@?=&%#.+-])(${path}[1-9]\\d{0,6})(?!\\d)`, 'g');
export const validPrBase = value => typeof value === 'string' && basePattern.test(value);
export function prFromUrl(url) {
  const match=typeof url==='string' && urlPattern.exec(url);
  return match ? {label:`${match[2]}#${match[3]}`,url} : null;
}
export function collectPrSources(refs=[],text='',repos={}, {first=[],last=[]}={}) {
  const urls=new Set(first.filter(url=>prFromUrl(url)));
  let unresolvedPr=false;
  for(const ref of refs) {
    const match=/^([^#\s]+)#([1-9]\d{0,6})$/.exec(ref);
    const base=match && Object.hasOwn(repos,match[1]) && repos[match[1]];
    if(validPrBase(base))urls.add(base+match[2]);
    else if(match)unresolvedPr=true;
  }
  for(const match of (text??'').matchAll(reportPattern))urls.add(match[1]);
  for(const url of last)if(prFromUrl(url))urls.add(url);
  return {prUrls:[...urls],unresolvedPr};
}

/** @returns {{label:string,url:string}[]} */
export function prsFromSources(refs,text,repos,marks) {
  return collectPrSources(refs,text,repos,marks).prUrls.slice(0,5).map(prFromUrl);
}

export function prParts(url) {
  const match=typeof url==='string' && urlPattern.exec(url);
  return match ? {owner:match[1],repo:match[2],number:Number(match[3])} : null;
}
export function prUrlsIn(text) {
  return [...new Set([...(text??'').matchAll(reportPattern)].map(match=>match[1]).filter(url=>prFromUrl(url)))];
}
