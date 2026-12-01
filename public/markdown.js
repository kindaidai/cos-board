// 小さな許可リストの Markdown。入力の HTML は常に文字として扱う。
const raw=text=>({type:'pre',text});
const inlinePattern=/`[^`\n]*`|\*\*[^*\n]+\*\*|!?\[[^\[\]\n]*\]\([^\s()]*\)|https?:\/\/[^\s<>()]+/g;
export function safeLink(value) {
  try {const url=new URL(value);return ['http:','https:'].includes(url.protocol)?url.href:null;}catch{return null;}
}
export function parseInline(text) {
  const nodes=[];let end=0;
  for(const match of text.matchAll(inlinePattern)) {
    if(match.index>end)nodes.push({type:'text',text:text.slice(end,match.index)});
    const token=match[0];let node={type:'text',text:token};
    if(token.startsWith('`'))node={type:'code',text:token.slice(1,-1)};
    else if(token.startsWith('**'))node={type:'strong',text:token.slice(2,-2)};
    else if(!token.startsWith('!')) {
      const link=/^\[([^\]]*)\]\((.*)\)$/.exec(token);
      const href=safeLink(link?link[2]:token);
      if(href)node={type:'a',text:link?link[1]:token,href,...(link&&link[1]!==link[2]?{host:new URL(href).host}:{})};
    }
    nodes.push(node);
    if(node.host)nodes.push({type:'small',text:'（'+node.host+'）'});
    end=match.index+token.length;
  }
  if(end<text.length)nodes.push({type:'text',text:text.slice(end)});
  return nodes;
}
// 一覧・カード専用。切り詰められた記号も取り除き、入力は変更しない。
export function parseDisplayInline(text) {
  return parseInline(String(text??'')).map(node=>{
    if(node.type==='text')return {...node,text:node.text.replace(/\*\*|`/g,'')};
    if(node.type==='strong'&&node.text.includes('`'))return {type:'strong',children:parseDisplayInline(node.text)};
    return node;
  });
}
export function displayText(text) {
  const content=node=>node.text??(node.children??[]).map(content).join('');
  return parseDisplayInline(text).map(content).join('');
}
// 段落とリストだけに適用する。リンク・コードは不可分とし、括弧の状態は太字をまたぐ。
function readableInline(text) {
  const stack=[],closers={'（':'）','(':')','「':'」','『':'』'};
  let pending=false;
  const readable=node=>{
    if(node.type==='strong')return {type:'strong',children:parseInline(node.text).map(readable)};
    if(node.type!=='text') {
      if(node.type==='small')return node;
      const prefix=pending?'\n':'';pending=false;
      return prefix ? {type:'span',children:[{type:'text',text:prefix},node]} : node;
    }
    let result='';
    for(const char of node.text) {
      if(pending) {
        if(/\s/u.test(char))continue;
        if(!'。？?'.includes(char)){result+='\n';pending=false;}
      }
      result+=char;
      if(closers[char])stack.push(closers[char]);
      else if(char===stack.at(-1))stack.pop();
      if(!stack.length&&'。？?'.includes(char))pending=true;
    }
    return {...node,text:result};
  };
  return parseInline(text).map(readable);
}
function readableItem(text) {
  const match=/^([^。:：\n]{1,40})(: +|：\s*)(.*)$/u.exec(text);
  if(!match||/^(?:[a-z][a-z\d+.-]*:\s*\/\/|https?:)/i.test(text))return readableInline(text);
  const delimiter=match[1].length;
  // 記法の内部にあるコロンで分割するとコードやリンクそのものを壊してしまう。
  for(const token of text.matchAll(inlinePattern)) {
    if(token.index<=delimiter&&delimiter<token.index+token[0].length)return readableInline(text);
    if(token.index>delimiter)break;
  }
  return [{type:'strong',children:parseInline(match[1]+match[2].trim())},
    {type:'list-body',children:readableInline(match[3])}];
}
const cells=line=>line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(s=>s.trim());
const divider=line=>line.includes('|')&&cells(line).every(s=>/^:?-{3,}:?$/.test(s));
const item=line=>/^( *)([-+*]|\d+\.)[ \t]+(.*)$/.exec(line);
const heading=line=>/^(#{1,4})[ \t]+(.*)$/.exec(line);
const fence=line=>/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
const rule=line=>/^ {0,3}(?:-{3,}|\*{3,}|_{3,})[ \t]*$/.test(line);
export function parseMarkdown(text) {
  const fallback=()=>({type:'div',children:[raw(text)]});
  if(new TextEncoder().encode(text).length>65536)return fallback();
  // 各行の原文と区切りを残し、全文・diff に改行の正規化をしない。
  const lines=text.match(/[^\n]*\n|[^\n]+$/g)??[];
  if(lines.length>10000)return fallback();
  const clean=lines.map(s=>s.replace(/\r?\n$/,''));
  const children=[];let i=0;
  const starts=j=>heading(clean[j])||fence(clean[j])||item(clean[j])||rule(clean[j])||/^>/.test(clean[j])||(j+1<lines.length&&divider(clean[j+1]));
  while(i<lines.length) {
    const line=clean[i];
    if(!line.trim()){i++;continue;}
    if(/^##[ \t]+全文[ \t]*$/.test(line)){children.push(raw(lines.slice(i).join('')));break;}
    const f=fence(line);
    if(f) {
      const start=i++;
      while(i<lines.length){const end=fence(clean[i]);if(end&&end[1][0]===f[1][0]&&end[1].length>=f[1].length&&!end[2].trim())break;i++;}
      const content=lines.slice(start+1,i).join('');if(i<lines.length)i++;
      children.push(f[2].trim()==='diff'?raw(lines.slice(start,i).join('')):{type:'pre',children:[{type:'code',text:content}]});continue;
    }
    const h=heading(line);if(h){children.push({type:'h'+h[1].length,children:parseInline(h[2])});i++;continue;}
    if(rule(line)){children.push({type:'hr'});i++;continue;}
    if(i+1<lines.length&&divider(clean[i+1])) {
      const rows=[cells(line)];i+=2;
      while(i<lines.length&&clean[i].includes('|')&&clean[i].trim()){rows.push(cells(clean[i++]));if(rows.length>500)return fallback();}
      if(rows.some(r=>r.length>50))return fallback();
      children.push({type:'table-wrap',children:[{type:'table',children:rows.map((row,n)=>({type:'tr',children:row.map(cell=>({type:n?'td':'th',children:parseInline(cell)}))}))}]});continue;
    }
    if(/^>/.test(line)) {
      const quote=[];while(i<lines.length&&/^>/.test(clean[i])){if(/^>{9}/.test(clean[i]))return fallback();quote.push(clean[i++].replace(/^>[ \t]?/,''));}
      children.push({type:'blockquote',children:parseInline(quote.join('\n'))});continue;
    }
    if(item(line)) {
      const stack=[];
      while(i<lines.length) {
        const m=item(clean[i]);if(!m)break;
        const indent=m[1].length,type=/\d/.test(m[2])?'ol':'ul';
        while(stack.length&&indent<stack.at(-1).indent)stack.pop();
        if(!stack.length||indent>stack.at(-1).indent) {
          if(stack.length>=2)return fallback();
          const list={type,...(type==='ol'?{start:Number.parseInt(m[2])}:{}),children:[]};
          if(stack.length)stack.at(-1).list.children.at(-1).children.push(list);else children.push(list);
          stack.push({indent,list});
        } else if(type!==stack.at(-1).list.type){const list={type,...(type==='ol'?{start:Number.parseInt(m[2])}:{}),children:[]};if(stack.length===1)children.push(list);else stack.at(-2).list.children.at(-1).children.push(list);stack.at(-1).list=list;}
        stack.at(-1).list.children.push({type:'li',children:readableItem(m[3])});i++;
      }
      continue;
    }
    const paragraph=[line];i++;while(i<lines.length&&clean[i].trim()&&!starts(i))paragraph.push(clean[i++]);
    children.push({type:'p',children:readableInline(paragraph.join('\n'))});
  }
  return {type:'div',children};
}
export function renderMarkdown(tree,document) {
  const tags=new Set(['div','pre','code','strong','a','p','h1','h2','h3','h4','ul','ol','li','table','tr','th','td','blockquote','hr','small']);
  function render(node) {
    const el=document.createElement(tags.has(node.type)?node.type:['table-wrap','list-body'].includes(node.type)?'div':'span');
    if(node.type==='table-wrap')el.className='markdown-table';
    if(node.type==='list-body')el.className='markdown-list-body';
    if(node.type==='ol')el.start=node.start;
    if(node.type==='small')el.className='link-host';
    if(node.text!==undefined)el.textContent=node.text;
    if(node.type==='a'&&safeLink(node.href)){el.href=safeLink(node.href);el.target='_blank';el.rel='noopener noreferrer';}
    for(const child of node.children??[])el.append(render(child));
    return el;
  }
  return render(tree);
}
