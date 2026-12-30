import {findMediaPaths,mediaUrl} from './media-paths.js';

function openButton(document,{path,name},open,withName) {
  const button=document.createElement('button');
  const label=withName?'Finder で開く: '+name:'Finder で開く';
  button.type='button';
  button.className='media-open';
  button.title=path;
  button.textContent=label;
  button.addEventListener('click',async event=>{
    event.stopPropagation();
    button.disabled=true;
    button.textContent='開いています…';
    const result=await open(path);
    button.textContent=result.ok?'開きました':result.message;
    setTimeout(()=>{
      button.textContent=label;
      button.disabled=false;
    },result.ok?1500:4000);
  });
  return button;
}

function wrapCode(node,document,matches,open,block) {
  const wrapper=document.createElement(block?'div':'span');
  wrapper.className=block?'media-block':'media-inline';
  node.parentNode.insertBefore(wrapper,node);
  wrapper.append(node);
  const seen=new Set();
  for(const match of matches) {
    if(seen.has(match.path))continue;
    seen.add(match.path);
    wrapper.append(openButton(document,match,open,true));
  }
}

function splitText(node,document,matches,open) {
  const text=node.textContent;
  node.textContent='';
  function appendText(value) {
    const span=document.createElement('span');
    span.textContent=value;
    node.append(span);
  }
  let start=0;
  for(const match of matches) {
    appendText(text.slice(start,match.end));
    node.append(openButton(document,match,open,false));
    start=match.end;
  }
  if(start<text.length)appendText(text.slice(start));
}

function gallery(document,images,url) {
  const group=document.createElement('div');
  group.className='media-gallery';
  for(const [path,name] of images) {
    if(group.children.length===12)break;
    const link=document.createElement('a');
    link.href=url(path);
    link.target='_blank';
    link.rel='noopener noreferrer';
    const image=document.createElement('img');
    image.alt=name;
    image.loading='lazy';
    image.addEventListener('error',()=>{link.textContent=name+'（表示できません）';});
    image.src=link.href;
    link.append(image);
    group.append(link);
  }
  if(images.size>12) {
    const more=document.createElement('span');
    more.textContent='ほか '+(images.size-12)+' 件';
    group.append(more);
  }
  return group;
}

export function addMediaLinks(root,document,{canOpen,open,url=mediaUrl}) {
  let count=0;
  const images=new Map();
  function walk(node) {
    const tag=node.tagName.toLowerCase();
    if(['button','a','small'].includes(tag))return;
    // フェンス内の code は pre 全体の一部として一度だけ扱う。
    const code=tag==='pre'||tag==='code';
    if(!code && node.children.length) {
      for(const child of [...node.children])walk(child);
      return;
    }
    const matches=findMediaPaths(node.textContent);
    count+=matches.length;
    for(const {kind,path,name} of matches)if(kind==='image')images.set(path,name);
    if(!canOpen||!matches.length)return;
    if(code)wrapCode(node,document,matches,open,tag==='pre');
    else splitText(node,document,matches,open);
  }
  walk(root);
  if(images.size)root.append(gallery(document,images,url));
  return count;
}
