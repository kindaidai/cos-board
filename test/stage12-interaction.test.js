import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../public/reading.js').catch(()=>({}));
test('同内容・generatedAtだけの更新では描き直さず選択中は最大60秒待つ',()=>{
 assert.equal(typeof mod.createRenderGate,'function');let now=0,selected=false;const seen=[];
 const gate=mod.createRenderGate({now:()=>now,selected:()=>selected,render:value=>seen.push(value)});
 gate.update({x:1,generatedAt:'a'});gate.update({x:1,generatedAt:'b'});assert.equal(seen.length,1);
 selected=true;gate.update({x:2});now=59999;gate.update({x:3});assert.equal(seen.length,1);
 now=60000;gate.flush();assert.equal(seen.length,2);assert.equal(seen[1].x,3);
 selected=true;gate.update({x:4});selected=false;gate.flush();assert.equal(seen.at(-1).x,4);
});
test('ボード内の空でない選択だけ更新を遅らせ、5px以上の移動と選択はクリックを止める',()=>{
 assert.equal(typeof mod.hasReadingSelection,'function');
 const anchor={};const document={getElementById:id=>({contains:n=>id==='board'&&n===anchor})};
 assert.equal(mod.hasReadingSelection({isCollapsed:false,anchorNode:anchor,toString:()=> '選択'},document),true);
 assert.equal(mod.hasReadingSelection({isCollapsed:false,anchorNode:{},toString:()=> '選択'},document),false);
 assert.equal(mod.allowActivation({x:0,y:0},{clientX:3,clientY:4},null),false);
 assert.equal(mod.allowActivation({x:0,y:0},{clientX:2,clientY:2},null),true);
 assert.equal(mod.allowActivation(null,{}, {isCollapsed:false,toString:()=> '選択'}),false);
});
test('コピーは指定文字だけを送り拒否時はそのノードを選択する',async()=>{
 assert.equal(typeof mod.copyText,'function');let copied,selected;
 const node={textContent:'! git status'};
 await mod.copyText(node,{clipboard:{writeText:async text=>{copied=text;}}});assert.equal(copied,'! git status');
 const document={createRange:()=>({selectNodeContents:n=>{selected=n;}})};const selection={removeAllRanges(){},addRange(){}};
 assert.equal(await mod.copyText(node,{clipboard:{writeText:async()=>{throw Error();}},document,selection}),false);assert.equal(selected,node);
 for(const value of ['! a','/tmp/a','~/a','herdr list','git status','npm test','gh pr list'])assert.equal(mod.commandCode(value),true);
 assert.equal(mod.commandCode('普通の文'),false);
});
test('ドラッグ後もキーボード操作を妨げず、次の押下で状態をリセットする',()=>{
 assert.equal(typeof mod.createActivationGuard,'function');const guard=mod.createActivationGuard();
 guard.begin({clientX:10,clientY:10});guard.move({clientX:15,clientY:10});assert.equal(guard.allows(null),false);
 guard.keyboard();assert.equal(guard.allows(null),true);
 guard.begin({clientX:1,clientY:1});assert.equal(guard.allows(null),true);
});
