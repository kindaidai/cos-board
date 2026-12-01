#!/usr/bin/env node
import {parseTurnsOptions,runTurns,turnsUsage} from '../src/turns/run.js';
try{
 const result=await runTurns(parseTurnsOptions(process.argv.slice(2)));
 if(result.stdout)process.stdout.write(result.stdout);
 if(result.stderr)process.stderr.write(result.stderr+'\n');
 process.exitCode=result.code;
}catch(error){console.error(String(error.message).replace(/[\x00-\x1f\x7f-\x9f]/g,' ')+'\n'+turnsUsage);process.exitCode=2;}
