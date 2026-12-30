export const nonemptySelection=selection=>Boolean(selection&&!selection.isCollapsed&&String(selection).length);
export function hasReadingSelection(selection,document) {
  return nonemptySelection(selection)&&['board','turns','detail','slack-intake'].some(id=>document.getElementById(id)?.contains?.(selection.anchorNode));
}
export function allowActivation(start,event,selection) {
  return !nonemptySelection(selection)&&(!start||Math.hypot(event.clientX-start.x,event.clientY-start.y)<5);
}
// 更新待ちの時刻は最初の変更で固定し、連続更新で期限を延長しない。
export function createRenderGate({render,selected,now=()=>Date.now()}) {
  let fingerprint=null,pending=null,waitingSince=null;
  const key=value=>JSON.stringify(value,(name,value)=>name==='generatedAt'?undefined:value);
  function flush() {
    if(!pending)return;
    if(selected()&&now()-waitingSince<60000)return;
    const value=pending;pending=null;waitingSince=null;fingerprint=key(value);render(value);
  }
  return {flush,update(value){
    const next=key(value);
    if(next===fingerprint){pending=null;waitingSince=null;return;}
    pending=value;waitingSince??=now();flush();
  }};
}
export const commandCode=text=>/^(?:! |\/|~\/|herdr |git |npm |gh )/.test(text);
export async function copyText(node,{clipboard=globalThis.navigator?.clipboard,document=globalThis.document,selection=globalThis.window?.getSelection()}={}) {
  try {if(!clipboard)throw Error();await clipboard.writeText(node.textContent.replace(/(?:\r?\n)+$/,''));return true;}
  catch {const range=document.createRange();range.selectNodeContents(node);selection?.removeAllRanges();selection?.addRange(range);return false;}
}
export function copyButton(node,document) {
  const button=document.createElement('button');button.type='button';button.className='copy-code';button.textContent='コピー';
  button.addEventListener('click',async event=>{
    event.stopPropagation();
    if(await copyText(node)){button.textContent='コピーしました';setTimeout(()=>{button.textContent='コピー';},1500);}
  });return button;
}
export function addCopyButtons(root,document) {
  function walk(node,inPre=false) {
    const tag=node.tagName?.toLowerCase();
    if((tag==='pre'||tag==='code')&&/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u.test(node.textContent.replace(/(?:\r?\n)+$/,'')))return;
    if(tag==='pre'||tag==='code'&&!inPre&&commandCode(node.textContent)) {
      // pre の中にボタンを入れず、コピー対象の本文をそのまま保つ。
      const wrapper=document.createElement(tag==='pre'?'div':'span');wrapper.className=tag==='pre'?'copy-block':'copy-inline';
      if(node.parentNode){node.parentNode.insertBefore(wrapper,node);wrapper.append(node,copyButton(node,document));}
      return;
    }
    for(const child of [...(node.children??[])])walk(child,inPre||tag==='pre');
  }
  walk(root);
}
// 抑止するのは場所への移動だけ。コピーや回答の操作は妨げない。
export function createActivationGuard() {
  let start=null,moved=false;
  return {
    begin(event){start={x:event.clientX,y:event.clientY};moved=false;},
    move(event){if(start&&!allowActivation(start,event,null))moved=true;},
    keyboard(){start=null;moved=false;},
    allows(selection){return !moved&&!nonemptySelection(selection);},
  };
}
