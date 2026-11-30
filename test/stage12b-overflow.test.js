import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../public/overflow.js').catch(()=>({}));
test('収まる回答欄には影を出さず、超えた欄では残っている側だけを示す',()=>{
 assert.equal(typeof mod.overflowEdges,'function');
 assert.deepEqual(mod.overflowEdges({scrollHeight:280,clientHeight:280,scrollTop:0}),{top:false,bottom:false});
 assert.deepEqual(mod.overflowEdges({scrollHeight:700,clientHeight:360,scrollTop:0}),{top:false,bottom:true});
 assert.deepEqual(mod.overflowEdges({scrollHeight:700,clientHeight:360,scrollTop:120}),{top:true,bottom:true});
 assert.deepEqual(mod.overflowEdges({scrollHeight:700,clientHeight:360,scrollTop:340}),{top:true,bottom:false});
});
test('寸法変更・スクロールで続きの影を更新し、破棄時に監視を解除する',()=>{
 assert.equal(typeof mod.observeOverflow,'function');
 const classes=new Map(),events=new Map();let resized,disconnected=false;
 const element={scrollHeight:300,clientHeight:300,scrollTop:0,children:[],classList:{toggle:(name,on)=>classes.set(name,on)},addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)};
 class ResizeObserver {constructor(fn){resized=fn;}observe(){}disconnect(){disconnected=true;}}
 const stop=mod.observeOverflow(element,{ResizeObserver});
 assert.equal(classes.get('overflow-bottom'),false);
 element.scrollHeight=800;resized();assert.equal(classes.get('overflow-bottom'),true);
 element.scrollTop=500;events.get('scroll')();assert.equal(classes.get('overflow-bottom'),false);assert.equal(classes.get('overflow-top'),true);
 stop();assert.equal(events.size,0);assert.equal(disconnected,true);
});
