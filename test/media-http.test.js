import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readAssets} from '../src/io/read-sources.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {get} from 'node:http';
import {mkdir,mkdtemp,writeFile,truncate,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {httpFixture,origin} from './one-tap-helpers.js';
import {createMediaFiles} from '../src/io/media-files.js';
import {mediaUrl} from '../public/media-paths.js';

const remote={origin,logins:['example'],mode:'view'};
const endpoint='/api/media-open',path='~/secret.png',url=mediaUrl(path);
const bytes=Buffer.from([137,80,78,71,0,255,128]);

async function fixture(t) {
  const home=await realpath(await mkdtemp(join(tmpdir(),'media-http-')));
  t.after(()=>rm(home,{recursive:true,force:true}));
  for(const name of ['secret.png','large.jpg','clip.mp4','fail.png'])await writeFile(join(home,name),bytes);
  await truncate(join(home,'large.jpg'),8388609);
  const calls=[];
  const execFile=(_,args,options,done)=>{
    calls.push(args);
    done(args[1].endsWith('fail.png')?Error(args[1]):null,'',args[1]);
  };
  const media=createMediaFiles({roots:[{real:home,given:home}],home,execFile});
  return {...await httpFixture(t,{media,remote}),calls};
}

function binaryGet(url) {
  return new Promise((resolve,reject)=>{
    get(url,res=>{
      const chunks=[];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
    }).on('error',reject);
  });
}

test('GET は元の画像だけを共通ヘッダー付きで返す',async t=>{
  const f=await fixture(t);
  const r=await binaryGet(f.url+url);
  assert.equal(r.status,200);
  assert.deepEqual(r.body,bytes);
  assert.equal(r.headers['content-type'],'image/png');
  assert.equal(r.headers['cache-control'],'no-store');
  assert.equal(r.headers['x-content-type-options'],'nosniff');
  assert.equal(r.headers['cross-origin-resource-policy'],'same-origin');
  assert.match(r.headers['content-security-policy'],/default-src 'self'/);
  for(const [route,status] of [['/api/media',400],[url+'&path=x',400],[url+'&x=y',400],
    [mediaUrl('~/bad.txt'),400],[mediaUrl('/secret.png'),403],[mediaUrl('~/missing.png'),404],
    [mediaUrl('~/clip.mp4'),415],[mediaUrl('~/large.jpg'),413]]) {
    const result=await f.send(route);
    assert.equal(result.status,status,route);
    assert.doesNotMatch(result.json().error,/secret|missing|clip|large/);
  }
  for(const [site,status] of [['same-origin',200],['none',200],['same-site',403],['cross-site',403]])
    assert.equal((await f.send(url,{headers:{'Sec-Fetch-Site':site}})).status,status);
});

test('POST は Origin 必須・トークン不要で失敗時もパスを出さない',async t=>{
  const f=await fixture(t);
  const headers={'Content-Type':'application/json'};
  assert.equal((await f.send(endpoint,{method:'POST',body:{path},headers})).status,403);
  for(const [body,status] of [[null,400],[{path,x:1},400],[{path:'x.png'},400],[{path:'~/a.txt'},400],
    [{path:'/secret.png'},403],[{path:'~/missing.png'},404],[' '.repeat(4096)+JSON.stringify({path}),400],
    [{path:'~/fail.png'},502]]) {
    const r=await f.post(endpoint,body);
    assert.equal(r.status,status);
    assert.doesNotMatch(r.json().error,/secret|missing|fail/);
  }
  assert.doesNotMatch(f.logs.join(' '),/fail.png/);
  assert.equal((await f.send(endpoint,{method:'POST',body:{path:'~/clip.mp4'},headers:{...headers,Origin:f.url}})).status,204);
  assert.equal(f.calls.length,2);
});

for(const enabled of [false,true])test('登録前の401を優先し、登録後も Finder は禁止 media='+enabled,async t=>{
  const f=enabled?await fixture(t):await httpFixture(t,{remote});
  assert.equal((await f.send(url,{remote:true})).status,401);
  assert.equal((await f.post(endpoint,{path},{},true)).status,401);
  const headers={Cookie:await f.pair()};
  assert.equal((await f.send(url,{remote:true,headers})).status,enabled?200:404);
  assert.equal((await f.post(endpoint,{path},headers,true)).status,enabled?403:404);
  if(enabled)assert.equal(f.calls.length,0);
});


test('ブラウザ用の両モジュールを JavaScript として配る',async t=>{
  const f=await httpFixture(t,{assets:await readAssets()});
  for(const route of ['/media-paths.js','/media-links.js']) {
    const r=await f.send(route);
    assert.equal(r.status,200);
    assert.match(r.headers['content-type'],/^text\/javascript/);
  }
});


test('起動時に cosRoot と設定の両方を配布対象にする',{timeout:15000},async t=>{
  const home=await mkdtemp(join(tmpdir(),'media-cli-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  for(const name of ['cos','extra']) {
    await mkdir(join(home,name));
    await writeFile(join(home,name,'a.png'),bytes);
  }
  const config=join(home,'config.json');
  await writeFile(config,JSON.stringify({mediaRoots:['~/extra']}));
  const child=spawn(process.execPath,['bin/cos-board.js','--port','0','--cos-root',join(home,'cos'),
    '--answers','off','--notify','none','--merge-auto','off','--terminal-app','none'],
    {env:{HOME:home,COS_BOARD_CONFIG:config,XDG_STATE_HOME:home,PATH:home}});
  t.after(async()=>{
    if(child.exitCode===null && !child.signalCode) {
      const exit=once(child,'exit');
      child.kill();
      await exit;
    }
  });
  const [data]=await once(child.stdout,'data');
  const base=data.toString().split('\n')[0];
  for(const name of ['cos','extra']) {
    const r=await binaryGet(base+mediaUrl('~/'+name+'/a.png'));
    assert.equal(r.status,200);
    assert.deepEqual(r.body,bytes);
  }
});
