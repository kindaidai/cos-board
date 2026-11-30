// 表示の上限はUTF-16の長さではなく文字数で数え、壊れたsurrogateも残さない。
export function firstCharacters(value, limit) {
  const text=value.toWellFormed();
  if(text.length<=limit)return text;
  const characters=[...text];
  return characters.length<=limit?text:characters.slice(0,limit).join('');
}
