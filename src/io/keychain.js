import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

export async function keychain(service){
  const {stdout}=await promisify(execFile)('/usr/bin/security',
    ['find-generic-password','-s',service,'-w'],{timeout:10000});
  return stdout.trim();
}
