import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,symlink,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {fixtureDirectory} from './helpers.js';
import {createRelay,closeRelay,readRelays} from '../src/io/relay.js';
import {validateRelay} from '../src/contract.js';

const base={version:1,task:'foo.bar',number:1,at:'2026-12-25T06:00:00Z',session:'abc'};
const record={...base,kind:'relay',to:['cos'],hints:[],request:1,seq:null,state:null,text:'頼み'};
const closed={...base,result:'dropped',delivered:[],note:'不要'};

test('契約は種別ごとの必須項目、日時、長さ、送達先を検査する',()=>{
 for(const bad of [{number:0},{number:1000000},{to:[]},{session:1},{seq:1},{text:'a'.repeat(501)},{at:'2026-02-29T00:00:00Z'},{kind:'text'}])
  assert.equal(validateRelay({...record,...bad},'open'),false);
 for(const bad of [{note:''},{result:'unknown'},{result:'done',delivered:[{to:'../',request:1}]}])
  assert.equal(validateRelay({...closed,...bad},'closed'),false);
});

test('同時作成と同時に閉じる競合、権限、閉じた番号の再利用防止',async t=>{
 const {root}=await fixtureDirectory(t),dir=join(root,'relay');
 assert.deepEqual(await readRelays(root),{items:[],unreadable:[]});
 const created=await Promise.all(Array.from({length:4},()=>createRelay(root,record)));
 assert.deepEqual(created.map(r=>r.number).sort(),[1,2,3,4]);
 const close=()=>closeRelay(root,'foo.bar',1,closed);
 assert.deepEqual((await Promise.all([close(),close()])).sort(),['already','closed']);
 assert.equal((await lstat(dir)).mode&0o777,0o700);
 for(const file of ['foo.bar.1.json','foo.bar.1.closed.json'])assert.equal((await lstat(join(dir,file))).mode&0o777,0o600);
 await writeFile(join(dir,'foo.bar.8.closed-2.json'),JSON.stringify({...closed,number:8}));
 assert.deepEqual(await createRelay(root,record),{number:9});
 await writeFile(join(dir,'foo.bar.999999.json'),'{}');
 await assert.rejects(createRelay(root,record));
});

test('symlink・名前の不一致・形の不正とキャッシュ更新、閉じた名前だけを見るモード',async t=>{
 const {root}=await fixtureDirectory(t),dir=join(root,'relay'),cache=new Map();
 await mkdir(dir);
 const put=(name,v)=>writeFile(join(dir,name),JSON.stringify(v));
 await put('foo.bar.1.json',record);
 await put('foo.bar.1.closed.json',{...closed,number:2});
 await symlink('foo.bar.1.json',join(dir,'foo.bar.2.json'));
 await put('foo.bar.3.json',record);
 await put('foo.bar.4.json',{});
 const read=()=>readRelays(root,{cache,verifyClosed:true});
 assert.deepEqual((await read()).items,[record]);
 assert.deepEqual((await read()).unreadable.sort(),['foo.bar.1.closed.json','foo.bar.2.json','foo.bar.3.json','foo.bar.4.json']);
 assert.deepEqual((await readRelays(root,{verifyClosed:false})).items,[]);
 await put('foo.bar.1.closed.json',closed);
 assert.deepEqual((await read()).items,[]);
});

test('送り元を指定すると他の送り元の開いた記録も閉じた記録も読まない',async t=>{
 const {root}=await fixtureDirectory(t),cache=new Map();
 await createRelay(root,record);
 await createRelay(root,{...record,task:'foo'});
 await createRelay(root,{...record,task:'foo'});
 await closeRelay(root,'foo',1,{...closed,task:'foo'});
 await writeFile(join(root,'relay','foo.3.json'),'{}');
 assert.deepEqual(await readRelays(root,{task:'foo.bar',cache}),{items:[record],unreadable:[]});
 assert.deepEqual([...cache.keys()],['foo.bar.1.json']);
});
