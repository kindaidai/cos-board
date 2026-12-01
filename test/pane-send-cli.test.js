import test from 'node:test';import assert from 'node:assert/strict';import {createHerdr} from '../src/io/herdr-cli.js';import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./fixtures/fake-herdr.js',import.meta.url));
for(const [mode,expected] of [['working',true],['idle',false],['agent_blocked',false],['agent_not_ready',false],['agent_not_found',false],['agent_prompt_stalled',null],['timeout',null],['{}',null],['null',null],['invalid',null],['wrong-id',null],['wrong-pane',null],['kill',null],['other',null]])test('prompt: '+mode,async()=>{
 const h=createHerdr({path,env:{...process.env,FAKE_PANE_PROMPT:mode}});assert.equal(typeof h.prompt,'function');const r=await h.prompt('wD1:p1','ask/1 答え');
 if(['working','idle'].includes(mode)){assert.equal(r.ok,true);assert.equal(r.moved,expected);}else{assert.equal(r.ok,false);assert.equal(r.sent,expected);assert.ok(!r.reason.includes('答え'));}
});
test('prompt は危険な引数を実行前に拒否する',()=>{const h=createHerdr({path});assert.equal(typeof h.prompt,'function');for(const text of ['',null,'-x','a\nb','a\u2028b','a'.repeat(4001)])assert.throws(()=>h.prompt('wD1:p1',text));assert.throws(()=>h.prompt('--help','ask/1'));});
