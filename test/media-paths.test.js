import test from 'node:test';
import assert from 'node:assert/strict';
import {findMediaPaths,mediaType,mediaUrl} from '../public/media-paths.js';

test('本文のパスを出現順に拾い、URL 内や拡張子の途中では切らない',()=>{
  const long='~/'+ 'a'.repeat(400);
  for(const [input,...paths] of [
    ['- 付ける画像: /Users/demo/develop/.cos/tasks/DEMO-101/design/a.png','/Users/demo/develop/.cos/tasks/DEMO-101/design/a.png'],
    ['~/develop/.cos/tasks/DEMO-101/share/1-x.png（獲得の画面）','~/develop/.cos/tasks/DEMO-101/share/1-x.png'],
    ['（画像: /Users/demo/a/lang-zh.png）','/Users/demo/a/lang-zh.png'],
    ['open ~/a/1.png ~/a/2.png','~/a/1.png','~/a/2.png'],
    ['open ~/a/share/*.png'],
    ['file:///Users/demo/a%20b.PNG と file://localhost/Users/demo/c.mov','file:///Users/demo/a%20b.PNG','file://localhost/Users/demo/c.mov'],
    ['https://example.com/Users/a.png https://example.com/~/b.png'],
    ['~/a.pngを見て。~/b.mp4と~/c.gif,~/d.webp','~/a.png','~/b.mp4','~/c.gif','~/d.webp'],
    ['~/a.png.bak ~/b.png. ~/c.png/ ~/d.png/e.txt ~/画面.png','~/b.png','~/c.png','~/画面.png'],
    ['画像:/Users/demo/a.jpeg) (~/b.png)','/Users/demo/a.jpeg','~/b.png'],
    ['foo~/a.png ./Users/a.png ~/a.pngx ~/a.txt'],
    [long+'.png',long+'.png'],[long+'a.png'],
    ['file:///Users/demo/a.png%20b.png','file:///Users/demo/a.png%20b.png'],
    ['~/a.png/日本語.txt ~/a.png* https://example.com/?p=/Users/demo/a.png'],
    ['~/a.png/日本語.png','~/a.png/日本語.png'],
    ['~/a.png+2.jpg','~/a.png+2.jpg'],
    ['~/a.png.原本.webp','~/a.png.原本.webp'],
    ['~/a.png.原本.txt'],
    ['~/a.png+2.txt'],
    ['~/a.png~ ~/b.png@2x.png ~/c.png=1','~/b.png@2x.png'],
    ['~/a.pngを見て。','~/a.png'],
    ['~/a.pngと~/b.png','~/a.png','~/b.png'],
    ['~/a.pngとb.pngを見て','~/a.png'],
    ['~/a.png... ~/b.png。','~/a.png','~/b.png'],
    ['~/a.png修正版.jpg','~/a.png']
  ]) assert.deepEqual(findMediaPaths(input).map(m=>m.path),paths,input);
});

test('位置・重複・種類と URL の符号化',()=>{
  const item={path:'~/a.MOV',name:'a.MOV',kind:'video'};
  assert.deepEqual(findMediaPaths(' ~/a.MOV ~/a.MOV'),[{...item,start:1,end:8},{...item,start:9,end:16}]);
  assert.deepEqual(mediaType('a.MOV'),{type:'video/quicktime',kind:'video'});
  assert.deepEqual(mediaType('a.JpG'),{type:'image/jpeg',kind:'image'});
  assert.equal(mediaType('a.constructor'),null);
  assert.equal(mediaUrl('~/a%20+.png'),'/api/media?path=~%2Fa%2520%2B.png');
});
