#!/usr/bin/env node
import {parseEventOptions} from '../src/watch/options.js';
import {runEvents} from '../src/watch/run.js';
import {createHerdr} from '../src/io/herdr-cli.js';
try {
 const options=parseEventOptions(process.argv.slice(2)),controller=new AbortController();
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>controller.abort());
 const result=await runEvents({...options,herdr:createHerdr({path:options.herdrPath}),signal:controller.signal},{onWarning:message=>process.stderr.write(message+'\n')});
 if(result.stdout)process.stdout.write(result.stdout);
 if(result.stderr)process.stderr.write(result.stderr+'\n');
 process.exitCode=result.code;
} catch(error) {
 console.error(error.message+'\nusage: cos-events [--cos-root PATH] [--herdr PATH] [--interval-ms N] [--settle-ms N] [--max-failures N] [--max-ledger-failures N] [--startup-retries N] [--done ID]');process.exitCode=2;
}
