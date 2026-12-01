import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../public/pane-send-text.js').catch(()=>null);
const choices=[{id:1,text:'はい: 説明'},{id:2,text:'いいえ：説明'}];
test('文を一つの実装で整形する',()=>{
 assert.ok(api);assert.equal(api.choiceName(' はい: 説明 '),'はい');assert.equal(api.choiceName('いいえ：説明'),'いいえ');
 assert.equal(api.flattenNote(' \r\n A\tB\r C\u2028D\u2029 \u0000 '),'A B ↵ C ↵ D');assert.equal(api.flattenNote('\u200b'), '');
 assert.equal(api.paneSendText({number:1,choices,choice:2,note:'一\n二'}),'ask/1 への答え（本人がボードの「この pane へ送る」を押して打ち込んだ文） ／ 選択: 2. いいえ ／ 本人の言葉: 一 ↵ 二');
 assert.match(api.paneSendText({number:1,choices,choice:null,note:'言葉'}),/本人の言葉: 言葉$/);
 assert.doesNotMatch(api.paneSendText({number:1,choices,choice:1,note:''}),/本人の言葉/);
});
test('入力の形、空白、文字数と作業の必須条件',()=>{
 assert.ok(api);const check=(extra={})=>api.checkPaneSend({form:'question',choices,choice:null,note:'言葉',...extra});
 assert.equal(check(),null);for(const extra of [{note:3},{choice:'1'},{choice:3},{note:'a'.repeat(2001)},{note:'\u200b'},{form:'work'},{form:'work',choice:2,note:' '}])assert.equal(typeof check(extra),'string');
 assert.equal(check({note:'😀'.repeat(2000)}),null);assert.equal(check({form:'work',choice:1,note:''}),null);
});

test('改行展開後に4000字を超える文を入力時に拒否する',()=>{assert.match(api.checkPaneSend({form:'question',choices,choice:null,note:'a\n'.repeat(1000)}),/4000/);});
