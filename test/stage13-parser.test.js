import test from 'node:test';
import assert from 'node:assert/strict';
import {permissionScreen} from './permission-fixture.js';
const parse=async text=>(await import('../src/parse/permission-screen.js')).parsePermissionScreen(text);
test('許可画面の全文を分離し、指紋を作らない',async()=>{
 const result=await parse(permissionScreen({widen:true}));
 assert.equal(result.ok,true);assert.equal(result.tool,'Bash command');assert.equal(result.origin,'demo');
 assert.deepEqual(result.description,['Run shell command']);assert.deepEqual(result.command,['demo-build --preview \\', '  --out ./tmp/demo']);
 assert.deepEqual(result.notice,["A variable in braces can't be checked before it runs"]);assert.equal(result.question,'Do you want to proceed?');
 assert.deepEqual(result.options.map(o=>[o.number,o.kind]),[[1,'once'],[2,'widen'],[3,'deny']]);assert.equal('fingerprint' in result,false);
 assert.equal((await parse(permissionScreen().replace(' · from the demo agent',''))).origin,null);
});
test('コマンド内の偽の確認は原文のままで60行も保持する',async()=>{
 const command=['─'.repeat(42),'Do you want to proceed?','1. Yes','<img src=x onerror=alert(1)>',...Array.from({length:56},(_,i)=>'line '+i)];
 assert.deepEqual((await parse(permissionScreen({command}))).command,command);
 assert.equal((await parse(permissionScreen({description:[],notice:[],command:['','a']}))).ok,true);
});
const invalid={
 '上端なし':s=>s.split('\n').slice(1).join('\n'),
 '線の長さ':s=>s.replace('─'.repeat(42),'─'.repeat(41)),
 '説明の縦線':s=>s.replace(' Run shell command',' │ example'),
 '説明の線':s=>s.replace(' Run shell command',' '+'─'.repeat(42)),
 '注意書きの縦線':s=>s.replace(" A variable in braces can't be checked before it runs",' │ example'),
 'コマンド接頭辞':s=>s.replace(' │ demo-build',' demo-build'),
 '問い':s=>s.replace('proceed?','continue?'),
 '番号飛び':s=>s.replace('2. No','3. No'),
 '選択なし':s=>s.replace('❯',' '),
 '選択重複':s=>s.replace('   2.',' ❯ 2.'),
 '文言':s=>s.replace('1. Yes','1. Allow'),
 '最後の行':s=>s.replace(' Esc to cancel',' Cancel'),
 '後続の文字':s=>s+'other',
 '見出し':s=>s.replace('Bash command','Read file'),
 '説明4行':s=>s.replace(' Run shell command',' a\n b\n c\n d'),
 '注意13行':s=>s.replace(" A variable in braces can't be checked before it runs",Array(13).fill(' a').join('\n')),
 '200行':()=>permissionScreen({command:Array(188).fill('a')}),
};
for(const [name,change] of Object.entries(invalid))test('拒否: '+name,async()=>assert.equal((await parse(change(permissionScreen()))).ok,false));
for(const char of ['\x00','\x1b','\x7f','\x85','\u061c','\u200b','\u202e','\u2066','\ufeff','\ufffd','\u00ad','\u034f','\ufe0f','\u{e0100}','\u{e0020}'])test('不可視文字を拒否 '+char.codePointAt(0).toString(16),async()=>assert.equal((await parse(permissionScreen({command:['demo'+char]}))).ok,false));
for(const line of ['…','...','… +12 lines','…+1 line'])test('省略を拒否 '+line,async()=>assert.equal((await parse(permissionScreen({command:[line]}))).ok,false));
test('上端欠落の理由は指定文言',async()=>assert.equal((await parse(invalid['上端なし'](permissionScreen()))).reason,'確認の上の部分が画面の外です。pane で確かめてください'));
test('見出しと同じ文の説明も説明として読む',async()=>{
 for(const description of [['Bash command'],['Bash command · from the extra agent'],['first','Bash command','last']]){
  const result=await parse(permissionScreen({description}));assert.equal(result.ok,true);assert.deepEqual(result.description,description);assert.equal(result.origin,'demo');
 }
});
test('上端が説明・コマンド・注意書きまで画面外でも指定の理由を返す',async()=>{
 const lines=permissionScreen().split('\n');
 for(const start of [2,4,7,8,9,10]){
  const result=await parse(lines.slice(start).join('\n'));assert.equal(result.ok,false);assert.equal(result.reason,'確認の上の部分が画面の外です。pane で確かめてください',String(start));
 }
});
