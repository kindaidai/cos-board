import {LIMITS} from '../contract.js';
export function runTail(text){
 let masked=0;const replacement=()=>{masked++;return '〔伏せ字〕';};
 let value=String(text??'').replace(/\r\n/g,'\n');
 value=value.replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END[^\n]*(?:\n|$)|$)/g,replacement);
 // A clipped read may contain the end of a key whose beginning is outside the read.
 if(/-----END[^\n]*PRIVATE KEY-----/.test(value))value=value.replace(/^[\s\S]*?-----END[^\n]*PRIVATE KEY-----/g,replacement);
 value=value.replace(/(Authorization\s*:\s*)[^\n]+/gi,(_,prefix)=>prefix+replacement()).replace(/(\bBearer\s+)[^\s,;]+/gi,(_,prefix)=>prefix+replacement());
 // JSON のように、キーが引用符で閉じられ、値が引用符の中にエスケープを含む形も伏せる。
 value=value.replace(/([\w.-]*(?:secret|token|password|passwd|pwd|api_key|access_key|private_key|credential|cookie|session)[\w.-]*["']?\s*[:=]\s*)(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|[^\s,;]+)/gi,(match,prefix,double,single)=>prefix+(double!==undefined?'"'+replacement()+'"':single!==undefined?"'"+replacement()+"'":replacement()));
 value=value.replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+|\bxox[a-z]-[A-Za-z0-9-]+|\bsk-[A-Za-z0-9_-]{20,}|\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,replacement);
 value=value.replace(/(:\/\/[^\s/:@]+:)[^\s/@]+(@)/g,(_,prefix,suffix)=>prefix+replacement()+suffix);
 value=value.replace(/[A-Za-z0-9+/=_-]{32,}/g,word=>/^[a-f0-9]{32,}$/i.test(word)||/[A-Z]/.test(word)&&/[a-z]/.test(word)&&/\d/.test(word)?replacement():word);
 value=value.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ');
 const lines=value.split('\n');if(lines.at(-1)==='')lines.pop();return {tail:lines.slice(-LIMITS.runTailLines).map(line=>[...line].slice(0,LIMITS.lineChars).join('')),masked};
}
