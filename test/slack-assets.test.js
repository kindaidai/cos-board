import test from 'node:test';import assert from 'node:assert/strict';import {readAssets} from '../src/io/read-sources.js';
test('Slack assets serve slack-view and all transitive browser module imports',async()=>{const assets=await readAssets();assert.ok(assets['/slack-view.js'],'slack-view.js を配る');const visited=new Set();function visit(path){if(visited.has(path))return;visited.add(path);assert.ok(assets[path],`${path} を配る`);for(const match of assets[path].body.matchAll(/from\s+['"](.+?)['"]/g)){const imported=new URL(match[1],'http://example.test'+path).pathname;visit(imported);}}visit('/board.js');assert.match(assets['/slack-view.js'].type,/javascript/);});

test('Slack standalone section is absent from the served page',async()=>{const assets=await readAssets();assert.doesNotMatch(assets['/'].body,/<section\b[^>]*\bid=["']slack["']/);});

test('Slack の受け取りの帯と表示モジュールを配る',async()=>{
 const assets=await readAssets();
 assert.match(assets['/'].body,/id="turn-filter-status"[^>]*><\/div>\s*<section id="slack-intake" aria-label="Slack の受け取り" hidden>/);
 assert.match(assets['/slack-intake-view.js']?.type??'',/javascript/);
});
