import test from 'node:test';
import assert from 'node:assert/strict';
import {readAssets} from '../src/io/read-sources.js';

test('セッションの配布パス、種類とブラウザの依存先',async()=>{
  const assets=await readAssets();
  for(const [path,type] of Object.entries({'/sessions':'text/html','/sessions.js':'text/javascript',
    '/session-view.js':'text/javascript','/timeline-view.js':'text/javascript','/sessions.css':'text/css','/board.css':'text/css'})){
    assert.equal(assets[path]?.type,type+'; charset=utf-8',path);
  }
  const seen=new Set();
  function visit(path){
    if(seen.has(path))return;
    seen.add(path);
    assert.ok(assets[path],path);
    for(const match of assets[path].body.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)){
      visit(new URL(match[1],'http://example.test'+path).pathname);
    }
  }
  visit('/sessions.js');
  assert.ok(seen.has('/session-view.js'));
  assert.ok(seen.has('/timeline-view.js'));
  assert.ok(!seen.has('/token.js'));
});

test('同じタブの相互リンクと CSP、モバイルとダークモード',async()=>{
  const assets=await readAssets();
  assert.match(assets['/'].body,/<p id="summary">[^<]*<\/p>\s*<p><a class="page-link" href="\/sessions">セッション一覧<\/a>/);
  const html=assets['/sessions'].body;
  assert.match(html,/<a href="\/">ボードへ戻る<\/a>/);
  assert.doesNotMatch(html,/id="(?:tiles|map|groups|totals)"/);
  for(const id of ['rows','axis','summary-line','timeline-status','legend','extra'])assert.ok(html.includes('id="'+id+'"'));
  assert.doesNotMatch(html,/<style\b|\s(?:style|on\w+)\s*=|\starget=/i);
  assert.deepEqual(html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi),['<script type="module" src="/sessions.js"></script>']);
  for(const href of ['/board.css','/sessions.css'])assert.ok(html.includes('href="'+href+'"'));
  const css=assets['/sessions.css'].body;
  assert.match(css,/@media \(max-width:700px\)/);
  assert.match(css,/@media \(max-width:1023px\)/);
  for(const name of ['claude','you','external','done'])assert.ok(css.includes('.band-'+name));
  assert.match(css,/--wait:\s*#2f5d8a/);
  assert.match(css,/prefers-color-scheme:dark[\s\S]*--wait:\s*#9dbfe6/);
});
