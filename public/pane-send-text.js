const empty=text=>/^[\s\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\p{Default_Ignorable_Code_Point}]*$/u.test(text);
export function choiceName(text){return text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ').split(/:\s|：/)[0].trim();}
export function flattenNote(note){
 const text=note.replace(/\r\n?|\u2028|\u2029/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ');
 return empty(text)?'':text.split('\n').map(s=>s.trim()).filter(s=>!empty(s)).join(' ↵ ');
}
export function checkPaneSend({form,choices,choice,note,number=9999}){
 if(typeof note!=='string'||!(choice===null||Number.isInteger(choice)))return '入力の形が不正です';
 if(choice!==null&&!choices.some(c=>c.id===choice))return '選択肢の範囲外です';
 if([...note].length>2000)return '言葉は 2000 字までです';
 if(form==='work'&&choice===null)return '作業には「済んだ」か「できない」を選んでください';
 if(form==='work'&&choice===2&&!flattenNote(note))return '理由を書いてから送ってください';
 if(choice===null&&!flattenNote(note))return '選択肢を選ぶか、言葉を書いてください';
 if([...paneSendText({number,choices,choice,note})].length>4000)return '打ち込む文は 4000 字までです';
 return null;
}
export function paneSendText({number,choices,choice,note}){
 const parts=[`ask/${number} への答え（本人がボードの「この pane へ送る」を押して打ち込んだ文）`];
 if(choice!==null){const option=choices.find(c=>c.id===choice);if(option)parts.push(`選択: ${option.id}. ${choiceName(option.text)}`);}
 const words=flattenNote(note);if(words)parts.push(`本人の言葉: ${words}`);return parts.join(' ／ ');
}
