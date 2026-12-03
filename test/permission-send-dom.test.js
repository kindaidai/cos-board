import test from 'node:test';import assert from 'node:assert/strict';import {renderPermission} from '../public/permission-view.js';import {DomNode,document,buttons} from './one-tap-helpers.js';
const permission={readable:true,tool:'Bash command',origin:null,description:[],command:['echo example'],notice:[],question:'Do you want to proceed?',options:[{number:1,text:'Yes',kind:'once'},{number:2,text:'Yes, allow example',kind:'widen'},{number:3,text:'No',kind:'deny'}]};
function setup(canPermissionSend=true){let now=0;const timers=[],clock={now:()=>now,setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){}},container=new DomNode('div'),actions=new DomNode('div'),calls=[],turn={paneId:'wD1:p1',permissionSend:{sendable:true,token:'b'.repeat(64)},canFocus:true,workspace:{id:'wD1'}};const view=renderPermission({container,actions,permission,turn,document,canOperateMac:false,canPermissionSend,clock,onPermissionSend:async body=>{calls.push(body);return {status:200,body:{sent:true,left:false}};}});return {actions,view,calls,advance(ms){now+=ms;for(const fn of timers.splice(0))fn();}};}
test('14 番号ボタンは400ms待ち、Yesは1回で送り全ボタンを無効にする',async()=>{const f=setup();assert.equal(buttons(f.actions).length,3);const yes=buttons(f.actions)[0];assert.equal(yes.disabled,true);yes.click();assert.equal(f.calls.length,0);f.advance(400);assert.equal(yes.disabled,false);yes.click();await new Promise(r=>setImmediate(r));assert.deepEqual(f.calls,[{paneId:'wD1:p1',number:1,token:'b'.repeat(64)}]);assert.ok(buttons(f.actions).every(b=>b.disabled));assert.match(f.actions.textContent,/確認が残っています/);});
test('14 widenは2回押しで確定も400ms待つ',async()=>{const f=setup();f.advance(400);buttons(f.actions)[1].click();assert.equal(f.calls.length,0);let confirm=buttons(f.actions).find(b=>b.textContent.includes('確定'));assert.ok(confirm);assert.equal(confirm.disabled,true);confirm.click();assert.equal(f.calls.length,0);f.advance(400);confirm.click();await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,1);assert.equal(f.calls[0].number,2);});
test('14 staleは送信を無効にし、権限なしは以前の表示',()=>{const f=setup();f.advance(400);f.view.invalidate('確認が変わりました');for(const b of buttons(f.actions))b.click();assert.equal(f.calls.length,0);assert.ok(buttons(f.actions).every(b=>b.disabled));const no=setup(false);assert.equal(buttons(no.actions).length,0);assert.match(no.actions.textContent,/番号はターミナルで押します/);});
test('Herdr がはっきり断った（sent:false）ときは、ボタンを戻して送り直せる',async()=>{
 const {mountPermissionActions}=await import('../public/permission-send.js');
 let now=0;const timers=[],clock={now:()=>now,setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){}},container=new DomNode('div'),calls=[];
 const replies=[{status:502,body:{code:'herdr_failed',sent:false,error:'Herdr が断りました'}},{status:200,body:{sent:true,left:true}}];
 mountPermissionActions({container,permission,turn:{paneId:'wD1:p1',permissionSend:{sendable:true,token:'c'.repeat(64)}},document,clock,send:async body=>{calls.push(body);return replies.shift();}});
 now=400;for(const fn of timers.splice(0))fn();
 buttons(container)[0].click();await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,1);assert.equal(buttons(container)[0].disabled,false);assert.match(container.textContent,/Herdr が断りました/);
 buttons(container)[0].click();await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,2);assert.ok(buttons(container).every(b=>b.disabled));
});
test('送れたか分からない（sent:null）ときは、送り直せない',async()=>{
 const {mountPermissionActions}=await import('../public/permission-send.js');
 let now=0;const timers=[],clock={now:()=>now,setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){}},container=new DomNode('div'),calls=[];
 mountPermissionActions({container,permission,turn:{paneId:'wD1:p1',permissionSend:{sendable:true,token:'d'.repeat(64)}},document,clock,send:async body=>{calls.push(body);return {status:502,body:{code:'herdr_unknown',sent:null,error:'送れたか分かりません'}};}});
 now=400;for(const fn of timers.splice(0))fn();
 buttons(container)[0].click();await new Promise(r=>setImmediate(r));
 assert.ok(buttons(container).every(b=>b.disabled));
});
