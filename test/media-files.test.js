import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,realpath,rm,symlink,writeFile,truncate} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMediaFiles,readMediaConfig,resolveMediaRoots} from '../src/io/media-files.js';

async function fixture(t) {
  const home=await realpath(await mkdtemp(join(tmpdir(),'media-')));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const real=join(home,'cos'),given=join(home,'alias');
  await mkdir(join(real,'dir.png'),{recursive:true});
  await symlink(real,given);
  return {home,real,given};
}

test('設定は有効な8件まで。ホーム以上・ファイル・存在しない root を除外',async t=>{
  const {home,real,given}=await fixture(t);
  const config=join(home,'config.json'),env={COS_BOARD_CONFIG:config};
  const read=()=>readMediaConfig({env,home});
  assert.deepEqual((await read()).roots,[]);
  await writeFile(config,'{}');
  assert.deepEqual(await read(),{roots:[],reason:null});
  await writeFile(config,JSON.stringify({mediaRoots:[null,'bad','~/alias',...Array(9).fill(real)]}));
  const {roots,reason}=await read();
  assert.ok(reason);
  assert.deepEqual(roots,['~/alias',...Array(7).fill(real)]);
  const logs=[];
  assert.deepEqual(await resolveMediaRoots({cosRoot:'~/alias',home,configured:['/',home,join(home,'..'),config,'~/none'],log:m=>logs.push(m)}),[{given,real}]);
  assert.equal(logs.length,5);
  assert.ok(logs.every(m=>!m.includes(home)));
});

test('macOS の別名で書いたホームとその上位も除外する',{skip:process.platform!=='darwin'},async t=>{
  const {home,real}=await fixture(t);
  const alias='/System/Volumes/Data';
  const logs=[];
  const roots=await resolveMediaRoots({cosRoot:alias+real,home,configured:[alias+home,alias+join(home,'..'),alias],log:m=>logs.push(m)});
  assert.deepEqual(roots,[{given:alias+real,real:alias+real}]);
  assert.deepEqual(logs,Array(3).fill('画像設定: 範囲が広すぎるフォルダを除外しました'));
});

test('入力・拡張子・範囲・実体の順に検査し、実体の種類で読み取る',async t=>{
  const {home,real,given}=await fixture(t);
  const {locate,read}=createMediaFiles({home,roots:[{real,given}],execFile:assert.fail});
  for(const input of [null,42,'','relative.png','/'.repeat(1025),'~/a\n.png','file://host/a.png','file:///a%2Fb.png','file:///a%00.png'])
    assert.deepEqual(await locate(input),{ok:false,code:'invalid'});
  await writeFile(join(home,'cos2.png'),'outside');
  await symlink('../cos2.png',join(real,'escape.png'));
  await writeFile(join(real,'text.txt'),'text');
  await symlink('text.txt',join(real,'bad.png'));
  for(const [code,paths] of Object.entries({
    unsupported:['/other.txt','~/cos/bad.png'],
    outside:['~/cos/../cos2.png','~/cos2.png','~/none.png','~/cos/escape.png'],
    missing:['~/cos/dir.png','~/cos/none.png']
  }))for(const path of paths)assert.deepEqual(await locate(path),{ok:false,code},path);
  const path=join(real,'dir.png','a b.jpg'),bytes=Buffer.from([0,255]);
  await writeFile(path,bytes);
  await symlink(path,join(real,'link.mov'));
  const located={ok:true,path,root:real,size:2,type:'image/jpeg',kind:'image'};
  assert.deepEqual(await locate('~/alias/link.mov'),located);
  assert.deepEqual(await locate('file://'+path.replace(' ','%20')),located);
  assert.deepEqual(await read(located),{ok:true,bytes});
  await truncate(path,8388609);
  assert.deepEqual(await read(await locate(path)),{ok:false,code:'too_large'});
  assert.deepEqual(await read(located),{ok:false,code:'missing'});
});

test('Finder には実体を単独の引数で渡し、失敗理由を固定する',async t=>{
  const {home,real,given}=await fixture(t);
  const path=join(real,'-x ;.png');
  await writeFile(path,'');
  let error,args;
  const execFile=(...values)=>{const done=values.pop();args=values;done(error,'',path);};
  const media=createMediaFiles({home,roots:[{given,real}],execFile});
  const located=await media.locate(join(given,'-x ;.png'));
  assert.deepEqual(await media.reveal(located),{ok:true});
  assert.deepEqual(args,['open',['-R',path],{timeout:2000,killSignal:'SIGKILL'}]);
  error=new Error(path);
  assert.deepEqual(await media.reveal(located),{ok:false,reason:'failed'});
  error.killed=true;
  assert.deepEqual(await media.reveal(located),{ok:false,reason:'timeout'});
});
