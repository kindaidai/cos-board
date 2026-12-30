export const MEDIA_TYPES=Object.freeze({
  png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',
  webp:'image/webp',mp4:'video/mp4',mov:'video/quicktime'
});

export function mediaType(path) {
  const extension=/\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
  if(!Object.hasOwn(MEDIA_TYPES,extension))return null;
  const type=MEDIA_TYPES[extension];
  return {type,kind:type.startsWith('image/')?'image':'video'};
}

// 長い本文でも各開始位置からの探索を 400 文字に制限する。
const candidate=new RegExp(String.raw`(?<![A-Za-z0-9_.~\/])(?:file:\/\/|~\/|\/Users\/)[\p{L}\p{N}\p{M}_.~+@%=\/-]{0,400}?\.(?:${Object.keys(MEDIA_TYPES).join('|')})(?![A-Za-z0-9_%*~+@=-]|\.[\p{L}\p{N}]|\/[\p{L}\p{N}_.])`,'giu');

export function findMediaPaths(text) {
  const urls=text.matchAll(/https?:\/\/[^\s<>()（）「」、。]+/gi);
  let url=urls.next().value;
  const result=[];
  for(const {0:path,index:start} of text.matchAll(candidate)) {
    while(url && url.index+url[0].length<=start)url=urls.next().value;
    if(url && url.index<=start)continue;
    result.push({start,end:start+path.length,path,name:path.slice(path.lastIndexOf('/')+1),kind:mediaType(path).kind});
  }
  return result;
}

export const mediaUrl=path=>'/api/media?path='+encodeURIComponent(path);
