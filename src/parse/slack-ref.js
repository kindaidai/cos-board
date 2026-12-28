const permalink=/https:\/\/[a-z0-9-]+\.slack\.com\/archives\/([A-Z0-9]+)\/p(\d{10})(\d{6})(?=$|[\s?<>|()\[\]{}"'「」『』【】（）〈〉、。，．！？：；]|[.,](?=$|[\s)>\]}]))/g;
const whole=new RegExp('^'+permalink.source+'(?:\\?[^\\s\\x00-\\x1f\\x7f-\\x9f]*)?$');
const recordId=([,channel,seconds,fraction])=>channel+':'+seconds+'.'+fraction;

export function slackRecordId(url){
 const match=typeof url==='string'&&whole.exec(url);
 return match?recordId(match):null;
}
export function slackRefIds(text){
 return Array.from((text??'').matchAll(permalink),recordId);
}
