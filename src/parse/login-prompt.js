export function loginPrompt(lines){
 let prompt=null,codeAt=-Infinity;
 for(const [index,raw] of (lines??[]).entries()){
  const line=raw.trim(),url=/^https:\/\/device\.sso\.[a-z0-9-]+\.amazonaws\.com\/(?:\?user_code=([A-Z0-9]{4}-[A-Z0-9]{4}))?$/.exec(line);
  if(url){prompt={url:line,code:url[1]??null};codeAt=-Infinity;continue;}
  if(line==='Then enter the code:')codeAt=index;
  else if(prompt&&!prompt.code&&index-codeAt<=3&&/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(line))prompt.code=line;
 }
 return prompt;
}
