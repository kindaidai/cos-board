const SEND=/送[っりる]|送信|返信|返事|返[しす]|投稿|知らせ|伝え|報告|お願い|依頼|頼[んむみ]|聞[いくき]|催促|\[Slack\]/i;
const DESTINATION=/^[ \t]*(?:[-*+][ \t]+)?(?:\*\*)?送り先(?:\*\*)?[ \t]*[:：][ \t]*(.+)$/gm;
const SLACK=/(?<![\w-])#(?!\d+(?:[^\w-]|$))[^\s#]|スレッド|(?<![\w#@-])(?:DM|Slack)(?![\w@-])/i;
const OTHER=/(?<![\w#@-])(?:LINE|WhatsApp)(?![\w@-])/i;

function slackDestination(body){
  for(const [,value] of body.matchAll(DESTINATION))if(SLACK.test(value)&&!OTHER.test(value))return true;
  return false;
}

export function turnCategory({kind,form,title,body}){
  if(kind==='permission')return 'permission';
  // 表示用の題では送信の確認が末尾で切れていることがある。
  const heading=/^#{1,6}[ \t]+(.+)$/m.exec(body??'')?.[1].trim().replace(/^ask\/\d+(?:\s*[:：]\s*|\s+)/,'');
  const text=heading||title||'';
  if(kind==='merge'||/^\s*\[マージ\]/.test(text))return 'merge';
  if(/^\s*\[Slack[^\]]*\]/i.test(text))return 'slack';
  if(/^\s*\[Email[^\]]*\]/i.test(text))return 'email';
  if(/[（(]\s*(?:Slack|\[Slack\])\s*[）)]/i.test(text))return 'slack';
  if(/[（(]\s*(?:Email|\[Email\])\s*[）)]/i.test(text))return 'email';
  if(body&&SEND.test(text)&&slackDestination(body))return 'slack';
  return form==='work'||kind==='manual'?'work':'decision';
}
