#!/usr/bin/env node
import {writeReport,writeRelay,showReports,reportUsage} from '../src/report/report.js';
const args=process.argv.slice(2);
const result=args.length===5&&args[2]==='relay'?await writeRelay({id:args[0],request:args[1],to:args[3],text:args[4]}):
 args[0]==='show'?(args.length<=2?await showReports(args[1]):{code:2,stderr:reportUsage}):args.length===4?await writeReport({id:args[0],request:args[1],state:args[2],text:args[3]}):{code:2,stderr:reportUsage};
if(result.stdout)process.stdout.write(result.stdout);
if(result.stderr)process.stderr.write(result.stderr+'\n');
process.exitCode=result.code;
