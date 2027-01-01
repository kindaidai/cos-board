import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(process.env.TEST_COS_ROOT);
for(const name of ['lstat','open','readdir','realpath','rename','unlink','readFile']){
  const original=fs[name];
  fs[name]=(path,...args)=>{
    const target=resolve(path instanceof URL?fileURLToPath(path):String(path));
    if(target===root||target.startsWith(root+sep))return new Promise(()=>{});
    return original(path,...args);
  };
}
syncBuiltinESMExports();
