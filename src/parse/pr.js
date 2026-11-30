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
/** @returns {{label:string,url:string}[]} */
export function prsFromSources(refs=[],text='',repos={}) {
  const urls=new Set();
  for(const ref of refs) {
    const match=/^([^#\s]+)#([1-9]\d{0,6})$/.exec(ref);
    const base=match && Object.hasOwn(repos,match[1]) && repos[match[1]];
    if(validPrBase(base))urls.add(base+match[2]);
  }
  for(const match of (text??'').matchAll(reportPattern))urls.add(match[1]);
  return [...urls].slice(0,5).map(prFromUrl);
}
