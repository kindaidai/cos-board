import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,writeFile,readFile,chmod,stat,symlink,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const exec=promisify(execFile),up=resolve('bin/cos-board-up');let serial=0;
async function fixture(t) {
 const root=await mkdtemp(join(tmpdir(),'stage16-restart-')),dir=join(root,'state 日本'),bin=join(root,'bin');await mkdir(dir);await mkdir(bin);
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:20}));
 const port=String(50000+(process.pid%10000)+serial++),file=join(dir,`board-${port}.args`);
 const scripts={
  curl:'#!/bin/bash\n[ -f "$COS_BOARD_STATE_DIR/running" ] || exit 7\nprintf \'%s\\n\' \'{"refreshSeconds":1,"settings":{"answers":"off","notify":"none","notifyPermission":"off"}}\'\n',
  ps:'#!/bin/bash\ncase "$*" in *-o*|*90000000*) [ -f "$COS_BOARD_STATE_DIR/running" ] || exit 1;; esac\necho "node bin/cos-board.js"\n',
  lsof:'#!/bin/bash\necho 90000000\n',
  nohup:'#!/bin/bash\nexec "$@"\n',
  stat:'#!/bin/bash\nif [ "${STAGE16_BAD_OWNER:-}" = 1 ] && [ "$2" = %u ]; then echo 999999; else /usr/bin/stat "$@"; fi\n',
  node:`#!${process.execPath}\nimport {writeFileSync} from 'node:fs';\nconst dir=process.env.COS_BOARD_STATE_DIR,args=process.argv.slice(2);\nif(args[0].endsWith('cos-board-open.js')){writeFileSync(dir+'/opened','yes');process.exit(0);}\nwriteFileSync(dir+'/launch.json',JSON.stringify(args));\nif(!args.includes('--fail'))writeFileSync(dir+'/running','yes');\n`,
 };
 for(const [name,body] of Object.entries(scripts)){await writeFile(join(bin,name),body,{mode:0o700});}
 const bashEnv=join(root,'bash-env');await writeFile(bashEnv,'kill() { rm -f "$COS_BOARD_STATE_DIR/running"; printf "%s\\n" "$*" >> "$COS_BOARD_STATE_DIR/killed"; }\nsleep() { /bin/sleep 0.01; }\n');
 const env={...process.env,PATH:bin+':'+process.env.PATH,BASH_ENV:bashEnv,COS_BOARD_STATE_DIR:dir,COS_BOARD_PORT:port};
 const run=async(args=[],extra={})=>{try{const r=await exec('/bin/bash',[up,...args],{env:{...env,...extra},timeout:15000});return {...r,code:0};}catch(e){return {code:e.code,stdout:e.stdout,stderr:e.stderr};}};
 const launched=async()=>JSON.parse(await readFile(join(dir,'launch.json'),'utf8')).slice(1);
 const saved=async()=>{const buffer=await readFile(file);assert.ok(buffer.length===0||buffer.at(-1)===0);return buffer.length?buffer.toString().slice(0,-1).split('\0'):[];};
 return {dir,file,port,run,launched,saved};
}
const unusual=['--notify','none','--cos-root','空白 日本 "引用" $(printf injected)\n二行目','','--answers','off'];
test('成功した引数をNUL区切り600で保存し、改行・引用・空文字もそのまま引き継ぐ',async t=>{
 const f=await fixture(t);let r=await f.run(['--',...unusual]);assert.equal(r.code,0,r.stderr);assert.deepEqual(await f.saved(),unusual);assert.equal((await stat(f.file)).mode&0o777,0o600);
 r=await f.run(['--restart']);assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/前の引数を引き継ぎました: /);assert.equal(r.stdout.split('\n').filter(s=>s.startsWith('前の引数')).length,1);
 assert.deepEqual(await f.launched(),['--port',f.port,...unusual]);assert.deepEqual(await f.saved(),unusual);
});
test('明示した引数だけに置換し、--だけなら保存も空にする',async t=>{
 const f=await fixture(t);assert.equal((await f.run(['--',...unusual])).code,0);
 const next=['--notify','none','--answers','on'];assert.equal((await f.run(['--restart','--',...next])).code,0);assert.deepEqual(await f.saved(),next);
 assert.equal((await f.run(['--restart','--'])).code,0);assert.deepEqual(await f.saved(),[]);assert.deepEqual(await f.launched(),['--port',f.port]);
 assert.equal((await f.run(['--restart'])).code,0);assert.deepEqual(await f.saved(),[]);
});
test('startとopenの新規起動、および停止中のrestartは保存を引き継がない',async t=>{
 for(const mode of [[],['--open'],['--restart']]){
  const f=await fixture(t);await writeFile(f.file,unusual.join('\0')+'\0',{mode:0o600});
  const r=await f.run(mode);assert.equal(r.code,0,r.stderr);assert.deepEqual(await f.launched(),['--port',f.port]);assert.deepEqual(await f.saved(),[]);assert.doesNotMatch(r.stdout,/引き継ぎました/);
 }
});
test('stopは動作中でも停止済みでも保存を消す',async t=>{
 const f=await fixture(t);assert.equal((await f.run(['--',...unusual])).code,0);assert.equal((await f.run(['--stop'])).code,0);await assert.rejects(readFile(f.file),{code:'ENOENT'});
 await writeFile(f.file,'old\0',{mode:0o600});assert.equal((await f.run(['--stop'])).code,0);await assert.rejects(readFile(f.file),{code:'ENOENT'});
});
for(const invalid of ['mode','unreadable','owner','symlink','directory','unterminated'])test(`保存が不正なら止める前に2で終了する: ${invalid}`,async t=>{
 const f=await fixture(t);assert.equal((await f.run(['--',...unusual])).code,0);
 if(invalid==='mode')await chmod(f.file,0o644);
 if(invalid==='unreadable')await chmod(f.file,0o000);
 if(invalid==='symlink'){await rm(f.file);await writeFile(join(f.dir,'other'),'value\0',{mode:0o600});await symlink(join(f.dir,'other'),f.file);}
 if(invalid==='directory'){await rm(f.file);await mkdir(f.file,{mode:0o600});}
 if(invalid==='unterminated')await writeFile(f.file,'broken');
 const r=await f.run(['--restart'],invalid==='owner'?{STAGE16_BAD_OWNER:'1'}:{});assert.equal(r.code,2,r.stderr);assert.match(r.stderr,/前の引数を読めません。-- で引数を付けてください/);
 assert.equal(await readFile(join(f.dir,'running'),'utf8'),'yes');await assert.rejects(readFile(join(f.dir,'killed')),{code:'ENOENT'});
});
test('旧版で記録が無ければ案内し既定で再起動する',async t=>{
 const f=await fixture(t);assert.equal((await f.run(['--',...unusual])).code,0);await rm(f.file);
 const r=await f.run(['--restart']);assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/前の引数の記録がありません。既定で起動します/);assert.deepEqual(await f.saved(),[]);
});
test('起動に失敗しても前の保存を置き換えたり削除したりしない',async t=>{
 const f=await fixture(t);assert.equal((await f.run(['--',...unusual])).code,0);const before=await readFile(f.file);
 const r=await f.run(['--restart','--','--notify','none','--fail']);assert.equal(r.code,1,r.stderr);assert.deepEqual(await readFile(f.file),before);
});
test('引数を保存するときはport指定を除く',async t=>{
 const f=await fixture(t);const r=await f.run(['--','--notify','none','--port','12345','--port=23456']);assert.equal(r.code,0,r.stderr);assert.deepEqual(await f.saved(),['--notify','none']);
});

for(const link of [false,true])test(`保存先が${link?'ディレクトリへのsymlink':'ディレクトリ'}なら保存成功にしない`,async t=>{
 const f=await fixture(t),directory=link?join(f.dir,'target'):f.file;await mkdir(directory);
 if(link)await symlink(directory,f.file);
 const r=await f.run(['--','--notify','none']);assert.equal(r.code,1);assert.match(r.stderr,/起動しましたが、引数を保存できませんでした/);
 assert.deepEqual(await readdir(directory),[]);assert.ok(!(await readdir(f.dir)).some(name=>name.includes('.tmp.')));
});

test('保存に失敗したら古い記録を残さず、次の引数なしの起動し直しで古い引数に戻さない',async t=>{
 const f=await fixture(t);assert.equal((await f.run(['--','--answers','on','--notify','none'])).code,0);
 const bin=join(f.dir,'..','bin');await writeFile(join(bin,'mktemp'),'#!/bin/bash\nexit 1\n',{mode:0o700});
 const r=await f.run(['--restart','--','--answers','off','--notify','none']);assert.equal(r.code,1);assert.match(r.stderr,/引数を保存できませんでした/);
 await assert.rejects(readFile(f.file),{code:'ENOENT'});
 await rm(join(bin,'mktemp'));const next=await f.run(['--restart']);assert.equal(next.code,0,next.stderr);
 assert.match(next.stdout,/前の引数の記録がありません/);assert.deepEqual(await f.launched(),['--port',f.port]);
});
test('記録があるのに止まっていたら、引き継がないことを1行で伝える',async t=>{
 const f=await fixture(t);await writeFile(f.file,unusual.join('\0')+'\0',{mode:0o600});
 const r=await f.run(['--restart']);assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/ボードは動いていませんでした。前の引数は使わず、既定で起動します/);
 const g=await fixture(t);await writeFile(g.file,unusual.join('\0')+'\0',{mode:0o600});
 assert.doesNotMatch((await g.run(['--restart','--','--notify','none'])).stdout,/動いていませんでした/);
});
