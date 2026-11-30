import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePermissionScreen} from '../src/parse/permission-screen.js';
import {permissionView} from '../src/judge/permission-view.js';
import {turnView} from '../public/turn-view.js';
import {permissionScreen} from './permission-fixture.js';
for(const field of ['command','description','notice'])test(field+'の省略らしい行を拒否する',()=>{
 for(const line of ['… rest','rest …','... rest','rest ...','⋮ rest','rest ⋮','  rest ...  ','prefix [+12 lines] suffix','prefix +12 lines suffix','prefix (12 more lines) suffix']){
  const result=parsePermissionScreen(permissionScreen({[field]:[line]}));
  assert.equal(result.ok,false,line);assert.equal(result.reason,'コマンドが省略されています',line);
 }
});
test('省略記号が行の途中にある通常のコマンドは保持する',()=>{
 const command=['echo a...b','echo a…b','echo a⋮b'];
 assert.deepEqual(parsePermissionScreen(permissionScreen({command})).command,command);
});
for(const char of ['\u2028','\u2029'])test('行区切りの不可視文字 '+char.codePointAt(0).toString(16)+' を拒否する',()=>{
 for(const field of ['command','description','notice'])assert.equal(parsePermissionScreen(permissionScreen({[field]:['demo'+char]})).ok,false);
});
test('枠42桁から左右余白4桁を引いた幅に達した行だけ折り返しの可能性を返す',()=>{
 for(const [command,mayWrap] of [[['x'.repeat(37)],false],[['x'.repeat(38)],true],[['あ'.repeat(19)],true],[['a\u0301'.repeat(37)],false]]){
  const p=permissionView({ok:true,stdout:permissionScreen({command})});assert.equal(p.readable,true);assert.equal(p.mayWrap,mayWrap);
 }
});
test('200行を超えた画面は末尾200行を残す',()=>{
 const text=Array.from({length:205},(_,i)=>String(i)).join('\n');
 const p=permissionView({ok:true,stdout:text});assert.equal(p.readable,false);assert.equal(p.lines.length,200);assert.equal(p.lines[0],'5');assert.equal(p.lines.at(-1),'204');
});
test('許可確認の入口は読めるかどうかで切り替わる',()=>{
 for(const [permission,label] of [[{readable:true},'全文を読む'],[{readable:false},'画面を読む'],[null,'画面を読む']])assert.equal(turnView({kind:'permission',permission},0).detailLabel,label);
});
test('説明や注意書きが長くても省略の理由を優先する',()=>{
 for(const [field,count] of [['description',4],['notice',13]]){
  const result=parsePermissionScreen(permissionScreen({[field]:[...Array(count-1).fill('line'),'... omitted']}));
  assert.equal(result.reason,'コマンドが省略されています');
 }
});
