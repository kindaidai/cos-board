import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHerdr} from '../io/herdr-cli.js';
import {readSources} from '../io/read-sources.js';
import {buildBoard} from '../judge/build-board.js';
import {parseLedger} from '../parse/ledger.js';

const clean=value=>String(value??'-').replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ');
export const turnsUsage='usage: cos-turns [--cos-root PATH] [--herdr PATH] [--json]';
/** @returns {import('../contract.js').TurnsOptions} */
export function parseTurnsOptions(args,home=homedir()){
 const options={cosRoot:join(home,'develop','.cos'),herdrPath:'herdr',json:false};
 for(let i=0;i<args.length;i++){
  const key=args[i];if(key==='--json'){options.json=true;continue;}
  const value=args[++i];
  if(!['--cos-root','--herdr'].includes(key)||!value||value.startsWith('--'))throw Error(`引数が不正です: ${key}`);
  const path=value==='~'?home:value.startsWith('~/')?`${home}/${value.slice(2)}`:value;
  if(key==='--cos-root')options.cosRoot=resolve(path);else options.herdrPath=path.includes('/')?resolve(path):path;
 }
 return options;
}
/** @param {import('../contract.js').TurnsOptions} options
 * @returns {Promise<import('../contract.js').TurnsResult>}
 */
export async function runTurns(options,{read=readSources,build=buildBoard,now=()=>new Date()}={}){
 try{
  const herdr=createHerdr({path:options.herdrPath});
  const sources=await read({cosRoot:options.cosRoot,herdr});
  // ボードは読めた行を表示するが、CLI では欠けた一覧を完全な一覧として渡さない。
  const ledger=sources.ledger?.kind==='text'?parseLedger(sources.ledger.text):null;
  if(ledger?.errors.length&&!ledger.value?.rows.length)return {code:2,stdout:'',stderr:'台帳を全部読めません: '+ledger.errors.map(e=>`${e.line} 行: ${clean(e.message)}`).join(' / ')};
  const board=build(sources,now());
  if(!board.ledger.ok)return {code:2,stdout:'',stderr:'台帳を取得できません: '+clean(board.ledger.reason)};
  const warnings=[];
  if(ledger?.errors.length)warnings.push('台帳の一部を読めません: '+ledger.errors.map(e=>`${e.line} 行: ${clean(e.message)}`).join(' / '));
  if(!board.herdr.ok||board.herdr.agentsPartial||board.herdr.workspacesPartial)warnings.push('Herdr の一覧を全部取得できず、許可の確認や pane から決まる行が欠けています'+(board.herdr.reason?': '+clean(board.herdr.reason):''));
  const stdout=options.json?JSON.stringify(board.turns)+'\n':board.turns.map(row=>[row.kind,row.label,row.taskId,row.deadline,row.summary].map(clean).join('\t')+'\n').join('');
  return {code:warnings.length?1:0,stdout,stderr:warnings.join('\n')};
 }catch(error){return {code:2,stdout:'',stderr:'一覧を取得できません: '+clean(error.message)};}
}
