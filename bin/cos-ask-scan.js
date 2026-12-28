#!/usr/bin/env node
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseAskContract,selfTellProblem} from '../src/answer/ask-contract.js';
import {selfTellOption} from '../src/judge/wait-contact.js';

let total=0,parsed=0,blocked=0;
for(const root of process.argv.slice(2)){
  const tasks=readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort();
  for(const task of tasks){
    const dir=join(root,task,'ask');
    let files;
    try{files=readdirSync(dir,{withFileTypes:true});}
    catch(error){if(error.code==='ENOENT')continue;throw error;}
    const names=files.filter(f=>f.isFile()&&/^\d+\.md$/.test(f.name)).map(f=>f.name);
    for(const name of names.sort((a,b)=>parseInt(a,10)-parseInt(b,10))){
      total++;
      const result=parseAskContract(readFileSync(join(dir,name),'utf8'));
      if(!result.ok)continue;
      parsed++;
      if(!selfTellProblem(result.value))continue;
      blocked++;
      for(const {id,text} of result.value.options){
        if(selfTellOption(text))console.log([join(task,'ask',name),id,text].join('\t'));
      }
    }
  }
}
console.log('総数 '+total+'　読めた数 '+parsed+'　止まる問いの数 '+blocked);
