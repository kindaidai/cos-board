import test from 'node:test';
import assert from 'node:assert/strict';
const md=await import('../public/markdown.js').catch(()=>({}));
class Node {
 constructor(tag){this.tagName=tag;this.children=[];this.textContent='';this.attributes={};}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(k,v){this.attributes[k]=v;}
}
const doc={createElement:tag=>new Node(tag)};
const all=n=>[n,...n.children.flatMap(all)];
const text=n=>n.textContent+n.children.map(text).join('');
function render(s){assert.equal(typeof md.parseMarkdown,'function');return md.renderMarkdown(md.parseMarkdown(s),doc);}
test('見出し・段落・二段リスト・表・引用・線・コード・リンクを安全なDOMにする',()=>{
 const root=render('# 題\n\n本文 **太字** `git status` https://tickets.example/\n\n- 一\n  - 二\n\n1. 順序\n\n|列|値|\n|---|---|\n|あ|い|\n\n> 引用\n\n---\n\n~~~js\nlet a = 1;\n~~~\n\n[文](https://tickets.example/path)');
 for(const tag of ['h1','p','strong','code','a','ul','ol','table','blockquote','hr','pre'])assert.ok(all(root).some(n=>n.tagName===tag),tag);
 for(const n of all(root).filter(n=>n.tagName==='a')){assert.equal(n.target,'_blank');assert.equal(n.rel,'noopener noreferrer');}
});
test('XSS・画像・未知の記法はテキストのまま描画する',()=>{
 const source='<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [x](data:text/html,x) ![画像](https://tickets.example/x) *斜体*\n\n|列|\n|---|\n|<img onerror="x">|\n\n[x](https://tickets.example/\"onclick=\"x)';
 const root=render(source);
 assert.ok(!all(root).some(n=>['script','img'].includes(n.tagName)));
 assert.ok(text(root).includes('[x](javascript:alert(1))'));
 assert.ok(text(root).includes('![画像](https://tickets.example/x)'));
 assert.ok(text(root).includes('*斜体*'));
 assert.ok(all(root).filter(n=>n.tagName==='a').every(n=>Object.keys(n.attributes).length===0));
});
test('全文は後続の見出し・CRLF・空白を含め一字も変えず、diffも原文を保つ',()=>{
 const raw='## 全文\r\n + 記号\r\n### 続き\r\n```\r\n x  \r\n```\r\n';
 const root=render('# 題\r\n'+raw);assert.equal(all(root).find(n=>n.tagName==='pre').textContent,raw);
 const diff='```diff\n-a\n+b\n```\n';assert.equal(all(render(diff)).find(n=>n.tagName==='pre').textContent,diff);
});
test('上限超過は全入力をpreで返し、悪意ある反復入力も短時間で終わる',()=>{
 for(const source of ['a'.repeat(65537),'行\n'.repeat(10001),'- 一\n  - 二\n    - 三',Array(52).fill('x').join('|')+'\n'+Array(52).fill('---').join('|')]){
 const root=render(source);assert.equal(root.children.length,1);assert.equal(root.children[0].tagName,'pre');assert.equal(root.children[0].textContent,source);}
 const start=performance.now();render('[**`'.repeat(16000));assert.ok(performance.now()-start<1000);
});
test('長い開始フェンスと多数の短い行も時間が入力サイズに比例する',()=>{
 const source='`'.repeat(30000)+'\n'+'x\n'.repeat(9000);
 const start=performance.now();const root=render(source);
 assert.equal(all(root).find(n=>n.tagName==='code').textContent,'x\n'.repeat(9000));
 assert.ok(performance.now()-start<1000);
});
test('表の501行目で全入力を原文に戻す',()=>{
 const source='|列|\n|---|\n'+'|値|\n'.repeat(500);const root=render(source);
 assert.equal(root.children.length,1);assert.equal(root.children[0].tagName,'pre');assert.equal(root.children[0].textContent,source);
});
