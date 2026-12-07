import {commandCautions} from '../answer/work-run.js';
export function macRequired(text){
 let active=false,fence=null;
 for(const line of String(text??'').replace(/\r\n/g,'\n').split('\n')){
  const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if(fence){if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim()){fence=null;continue;}}
  else {
   if(marker){fence=marker[1];continue;}
   const heading=/^(#{1,2})\s+(.*?)\s*#*\s*$/.exec(line);if(heading){active=heading[1]==='##'&&['作業','手順'].includes(heading[2]);continue;}
  }
  if(active&&(commandCautions(line).some(c=>['mac-browser','mac-clipboard'].includes(c))||/Chrome|(?<![\w/])\/mcp(?![\w-])|(?:手元|Mac|ローカル)\s*の\s*(?:ターミナル|端末|ブラウザ)/.test(line)))return true;
 }
 return false;
}
