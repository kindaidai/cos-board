import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMarkdown,renderMarkdown} from '../public/markdown.js';
class Node {
 constructor(tag){this.tagName=tag;this.children=[];this.textContent='';}
 append(...children){this.children.push(...children);}
}
const doc={createElement:tag=>new Node(tag)};
const all=n=>[n,...n.children.flatMap(all)];
test('表示文字が行き先と違うMarkdownリンクにはホストを小さく添える',()=>{
 const root=renderMarkdown(parseMarkdown('[手順](https://tickets.example:8443/path?q=a)\n[https://tickets.example/path](https://tickets.example/path)\nhttps://tickets.example/plain\n[x](javascript:alert)\n![画像](https://tickets.example/image)'),doc);
 const hints=all(root).filter(n=>n.tagName==='small');
 assert.deepEqual(hints.map(n=>n.textContent),['（tickets.example:8443）']);
 const container=all(root).find(n=>n.children.some(c=>c.tagName==='small'));
 const hintIndex=container.children.findIndex(n=>n.tagName==='small');assert.equal(container.children[hintIndex-1].tagName,'a');
 assert.equal(container.children[hintIndex-1].href,'https://tickets.example:8443/path?q=a');
});
