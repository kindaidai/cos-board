import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {stateDirectory} from '../io/token.js';
export function parseCheckOptions(args,home=homedir()) {
 const options={cosRoot:joinRoot(home),herdrPath:'herdr',stateDir:stateDirectory()};
 for(let i=0;i<args.length;i+=2){
  const key=args[i],value=args[i+1];
  if(!['--cos-root','--herdr','--gh','--slack-heartbeat'].includes(key)||!value||value.startsWith('--'))throw Error(`引数が不正です: ${key}`);
  const path=value==='~'?home:value.startsWith('~/')?`${home}/${value.slice(2)}`:value;
  if(key==='--cos-root')options.cosRoot=resolve(path);
  else if(key==='--slack-heartbeat')options.slackHeartbeat=resolve(path);
  else if(key==='--gh')options.ghPath=path.includes('/')?resolve(path):path;
  else options.herdrPath=path.includes('/')?resolve(path):path;
 }
 return options;
}
const joinRoot=home=>resolve(home,'develop','.cos');
