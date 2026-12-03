import {LIMITS} from '../contract.js';
const hidden=/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u;
export function workCommands(text){
 const commands=[],seen=new Set();let active=false,fence=null;
 const add=code=>{if(!code.startsWith('! '))return;const command=code.slice(2);if(!command.trim()||[...command].length>LIMITS.commandChars||hidden.test(command)||seen.has(command)||commands.length>=LIMITS.workCommands)return;seen.add(command);commands.push(command);};
 for(const line of String(text??'').replace(/\r\n/g,'\n').split('\n')){
  const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if(fence){if(marker&&marker[1][0]===fence.marker[0]&&marker[1].length>=fence.marker.length&&!marker[2].trim()){if(fence.active&&fence.lines.length===1)add(fence.lines[0]);fence=null;}else fence.lines.push(line);continue;}
  if(marker){fence={marker:marker[1],active,lines:[]};continue;}
  const heading=/^(#{1,2})\s+(.*?)\s*#*\s*$/.exec(line);if(heading){active=heading[1]==='##'&&['作業','手順'].includes(heading[2]);continue;}
  if(!active||/^\s*>/.test(line))continue;
  const ticks=[...line.matchAll(/`+/g)];
  for(let i=0;i<ticks.length;i++){const start=ticks[i];let end=i+1;while(end<ticks.length&&ticks[end][0].length!==start[0].length)end++;if(end===ticks.length)break;add(line.slice(start.index+start[0].length,ticks[end].index));i=end;}
 }
 return commands;
}
