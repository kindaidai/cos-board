import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
class Node {
 constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};this._text='';}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
 set textContent(text){this.children=[];this._text=String(text);}
 append(...nodes){for(const n of nodes){if(n.parentNode)n.parentNode.children.splice(n.parentNode.children.indexOf(n),1);n.parentNode=this;this.children.push(n);}}
 insertBefore(n,before){n.parentNode=this;this.children.splice(this.children.indexOf(before),0,n);}
 replaceChildren(...nodes){this._text='';this.children=[];this.append(...nodes);}
 contains(n){return n===this||this.children.some(c=>c.contains(n));}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}removeEventListener(){}setAttribute(k,v){this[k]=v;}
 showModal(){this.open=true;}close(){this.open=false;this.fire('close');}getBoundingClientRect(){return {left:10,right:500,top:10,bottom:500};}
 fire(type,extra={}){const event={type,target:this,clientX:20,clientY:20,stopPropagation(){},preventDefault(){},...extra};for(const fn of this.listeners[type]??[])fn(event);}
 click(){this.fire('click');}focus(){}
}
const all=n=>[n,...n.children.flatMap(all)];
test('許可の全文・コピー・paneへの移動・更新通知を実際のDOM結線で確認する',async t=>{
 const ids=['board','offline','connection','summary','alerts','drafts','turns','focus-status','detail','detail-subject','detail-title','detail-subtitle','detail-body','detail-stale','detail-ticket','answer-form','permission-actions'];
 const doc=new Node('document');doc.ownerDocument=doc;doc.hidden=false;doc.createElement=tag=>new Node(tag,doc);
 const nodes=Object.fromEntries(ids.map(id=>[id,doc.createElement('div')]));doc.getElementById=id=>nodes[id];doc.querySelectorAll=()=>[];
 let selectedNode;doc.createRange=()=>({selectNodeContents:n=>{selectedNode=n;}});
 const win={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},getSelection:()=>({isCollapsed:true,toString:()=>'',removeAllRanges(){},addRange(){}})};
 const permission={readable:true,tool:'Bash command',origin:'demo',description:['**説明** <script>demo</script>'],command:['<img src=x onerror=alert(1)>',...Array.from({length:59},(_,i)=>'  line '+i)],notice:['`注意`'],question:'Do you want to proceed?',options:[{number:1,text:'Yes',kind:'once'},{number:2,text:'Yes, allow demo',kind:'widen'},{number:3,text:'No',kind:'deny'}]};
 let turn={key:'pane:wD1:p1',kind:'permission',subject:'**タスク**',title:'**タスク**',summary:'確認',question:'Do you want to proceed?',options:[],taskId:'DEMO-101',paneId:'wD1:p1',workspace:{id:'wD1',number:1},label:'D1-p1',canFocus:true,permission,permissionSeq:1};
 let data={generatedAt:'2026-11-30T00:00:00Z',ledger:{ok:true},alerts:[],drafts:[],columns:[],turns:[turn],canWrite:true};
 const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>structuredClone(data)};});
 t.mock.method(globalThis,'setTimeout',()=>1);t.mock.method(globalThis,'clearTimeout',()=>{});
 globalThis.document=doc;globalThis.window=win;t.after(()=>{delete globalThis.document;delete globalThis.window;});
 await import('../public/board.js?stage13');const settle=async()=>{for(let i=0;i<8;i++)await tick();};await settle();
 const refresh=async()=>{win.listeners.pageshow();await settle();};
 const find=(root,text)=>all(root).find(n=>n.tagName==='BUTTON'&&n.textContent===text);
 assert.ok(find(nodes.turns,'全文を読む'),JSON.stringify({body:nodes.turns.textContent,offline:nodes.offline.textContent,connection:nodes.connection.textContent}));assert.ok(find(nodes.turns,'この pane に移る'));
 find(nodes.turns,'全文を読む').click();
 assert.equal(nodes['detail-subject'].textContent,'**タスク**');
 assert.equal(nodes['detail-title'].textContent,'許可の確認');
 assert.ok(nodes['detail-subtitle'].textContent.includes('**タスク**'));assert.ok(nodes['detail-subtitle'].textContent.includes('場所 1'));assert.ok(nodes['detail-subtitle'].textContent.includes('wD1:p1'));assert.ok(nodes['detail-subtitle'].textContent.includes('【D1-p1】'));
 const pre=all(nodes['detail-body']).find(n=>n.tagName==='PRE');assert.equal(pre.textContent,permission.command.join('\n'));
 const body=nodes['detail-body'].textContent;
 for(const text of ['Bash command','from the demo agent','説明','**説明** <script>demo</script>','画面の 60 行','`注意`'])assert.ok(body.includes(text),text);
 assert.ok(!all(nodes['detail-body']).some(n=>['IMG','SCRIPT','STRONG','CODE','INPUT'].includes(n.tagName)));
 assert.deepEqual(all(nodes['detail-body']).filter(n=>n.tagName==='BUTTON').map(n=>n.textContent),['コピー']);
 find(nodes['detail-body'],'コピー').click();await settle();assert.equal(selectedNode.textContent,permission.command.join('\n'));
 for(const text of ['Do you want to proceed?','Yes, allow demo','今回だけ','許可を広げる','断る','番号はターミナルで押します'])assert.ok(nodes['permission-actions'].textContent.includes(text),text);
 find(nodes['permission-actions'],'この pane に移って答える ↗').click();await settle();
 assert.deepEqual(JSON.parse(calls.find(c=>c.url==='/api/focus').options.body),{workspaceId:'wD1',paneId:'wD1:p1'});
 const saved=pre;
 turn.permission={...permission,command:['changed']};await refresh();assert.equal(nodes['detail-stale'].textContent,'確認が変わりました。閉じて読み直してください');
 const invalid=find(nodes['permission-actions'],'確認が変わりました。閉じて読み直してください');assert.ok(invalid);assert.equal(invalid.disabled,true);const sent=calls.length;invalid.click();await settle();assert.equal(calls.length,sent);assert.equal(all(nodes['detail-body']).find(n=>n.tagName==='PRE'),saved);
 turn.permission=permission;await refresh();assert.equal(nodes['detail-stale'].textContent,'確認が変わりました。閉じて読み直してください');
 nodes.detail.close();find(nodes.turns,'全文を読む').click();turn.permissionSeq=2;await refresh();assert.equal(nodes['detail-stale'].textContent,'確認が変わりました。閉じて読み直してください');
 nodes.detail.close();turn.permission={readable:false,reason:'上端なし',lines:['  原文 <img src=x>','\t**次**  ']};await refresh();find(nodes.turns,'画面を読む').click();assert.equal(all(nodes['detail-body']).find(n=>n.tagName==='PRE').textContent,'  原文 <img src=x>\nU+0009**次**  ');assert.ok(nodes['detail-body'].textContent.includes('上端なし'));
 data.turns=[];await refresh();assert.equal(nodes['detail-stale'].textContent,'もう待っていません');assert.ok(nodes['permission-actions'].textContent.includes('もう待っていません'));assert.equal(find(nodes['permission-actions'],'確認が変わりました。閉じて読み直してください').disabled,true);
 assert.ok(calls.filter(c=>c.options?.method==='POST').every(c=>c.url==='/api/focus'));
});
test('台帳外の画面も本文の変更を検出する',async()=>{
 const {permissionVersion}=await import('../public/permission-view.js');
 const turn={permission:null,permissionSeq:1};
 assert.notEqual(permissionVersion(turn,'first'),permissionVersion(turn,'second'));
});
