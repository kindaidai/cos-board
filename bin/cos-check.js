#!/usr/bin/env node
import {parseCheckOptions} from '../src/check/options.js';
import {runCheck} from '../src/check/run.js';
import {cleanCheck} from '../src/check/checks.js';
try{
 const result=await runCheck(parseCheckOptions(process.argv.slice(2)));
 if(result.stdout)process.stdout.write(result.stdout);
 if(result.stderr)process.stderr.write(result.stderr+'\n');
 process.exitCode=result.code;
}catch(error){
 const reason=cleanCheck(error.message);process.stdout.write('check-error\t-\t'+reason+'\n');
 console.error(reason+'\nusage: cos-check [--cos-root PATH] [--herdr PATH] [--gh PATH|none] [--slack-heartbeat PATH]');process.exitCode=2;
}
