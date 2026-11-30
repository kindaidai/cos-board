import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,stat,symlink,writeFile,readdir,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setup} from './answer-helpers.js';
import {parseOptions} from '../src/io/options.js';
const module=await import('../src/io/token.js').catch(()=>null);
test('トークンは起動ごとに更新され本人だけが読める',async t=>{
 const {root}=await setup(t);assert.ok(module,'token module');const dir=join(root,'state');
 const a=await module.createToken(dir);assert.equal(a.enabled,true);assert.match(a.token,/^[a-f0-9]{64}$/);assert.equal(await readFile(join(dir,'token-4270'),'utf8'),a.token);assert.equal((await stat(dir)).mode&0o777,0o700);assert.equal((await stat(join(dir,'token-4270'))).mode&0o777,0o600);
 const b=await module.createToken(dir);assert.notEqual(a.token,b.token);assert.deepEqual(await readdir(dir),['token-4270']);
});
test('symlink・通常ファイル・別所有者のstate-dirでは回答を無効にする',async t=>{
 const {root}=await setup(t);assert.ok(module);const real=join(root,'real');await mkdir(real);const link=join(root,'link');await symlink(real,link);const file=join(root,'file');await writeFile(file,'data');
 for(const [path,opts] of [[link,{}],[file,{}],[real,{uid:process.getuid()+1}]]){const r=await module.createToken(path,opts);assert.equal(r.enabled,false);assert.ok(r.reason);assert.equal(r.token,undefined);}
 assert.deepEqual(await readdir(real),[]);
});
test('answersは既定on、offを指定でき、state-dirのCLI引数を作らない',()=>{
 assert.equal(parseOptions([]).answers,'on');assert.equal(parseOptions(['--answers','off']).answers,'off');assert.throws(()=>parseOptions(['--answers','yes']));assert.throws(()=>parseOptions(['--state-dir','/tmp/no']));
});
