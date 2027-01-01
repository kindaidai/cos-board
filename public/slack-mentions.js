const mention=/<@([UW][A-Z0-9]{1,20})(?:\|[^>\n]*)?>|<!subteam\^(S[A-Z0-9]{1,20})(?:\|[^>\n]*)?>|<#([CG][A-Z0-9]{1,20})(?:\|[^>\n]*)?>/;
const other=/<https?:\/\/[^>|\s]+(?:\|[^>\n]*)?>|https?:\/\/[^\s<>]+|`[^`\n]+`|\*[^*\n]+\*/;
const plain=new RegExp(mention.source,'g');
const original=new RegExp(mention.source+'|'+other.source,'g');

export const hasMention=text=>mention.test(text);

export function mentionIds(texts,limit){
  const ids=new Set();
  if(limit<=0)return [];
  for(const text of texts){
    for(const [,user,group,channel] of text.matchAll(plain)){
      ids.add(user??group??channel);
      if(ids.size>=limit)return [...ids];
    }
  }
  return [...ids];
}

export function splitMentions(text,{judge=false}={}){
  const parts=[];
  let start=0;
  function append(match,offset,reach){
    const [raw,user,group,channel]=match,index=offset+match.index;
    if(index>start)parts.push({text:text.slice(start,index)});
    parts.push({text:raw,id:user??group??channel,kind:user?'user':group?'group':'channel',reach:reach||Boolean(channel)});
    start=index+raw.length;
  }
  for(const match of text.matchAll(judge?original:plain)){
    const [raw,user,group,channel]=match;
    if(user||group||channel)append(match,0,true);
    else if(raw[0]==='*'||raw[0]==='`'){
      for(const inner of raw.matchAll(plain))append(inner,match.index,false);
    }
  }
  if(start<text.length||!parts.length)parts.push({text:text.slice(start)});
  return parts;
}

export function refreshMentionNames(elements,names){
  for(const {dataset:data} of elements){
    if(!data?.slackId)continue;
    const notes=[];
    if(names!=null&&Object.hasOwn(names,data.slackId)){
      data.slackLabel=(data.slackKind==='channel'?'#':'@')+names[data.slackId];
    }else{
      delete data.slackLabel;
      if(names!=null)notes.push('名前は未確認');
    }
    if(names!=null&&data.slackReach==='no')notes.push('` や * の中: 届かないおそれ');
    if(notes.length)data.slackNote='（'+notes.join('・')+'）';
    else delete data.slackNote;
  }
}

export function decorateMentions(root,{names,document}){
  if(names==null)return;
  function walk(node,inPre){
    if(node.dataset?.slackId)return refreshMentionNames([node],names);
    const tag=node.tagName?.toLowerCase();
    if(node!==root&&['button','a','small'].includes(tag))return;
    const judge=inPre||tag==='pre';
    if(node.children.length){
      for(const child of node.children)walk(child,judge);
      return;
    }
    const text=node.textContent;
    if(!hasMention(text))return;
    node.textContent='';
    for(const part of splitMentions(text,{judge})){
      const span=document.createElement('span');
      if(part.id){
        span.className='slack-mention';
        span.dataset.slackId=part.id;
        span.dataset.slackKind=part.kind;
        if(!part.reach)span.dataset.slackReach='no';
        const id=document.createElement('span');
        id.className='slack-mention-id';
        id.textContent=part.text;
        span.append(id);
        refreshMentionNames([span],names);
      }else span.textContent=part.text;
      node.append(span);
    }
  }
  walk(root,false);
}
