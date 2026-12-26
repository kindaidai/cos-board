import {turnCategory} from './turn-category.js';
import {askCodeLines} from '../parse/ask-code.js';
import {production} from './production.js';

const money=/返金|送金|請求/;
const sensitive=text=>production.test(text)||money.test(text);

export function batchAnswer(ask,open){
  const no=blocked=>({eligible:false,choice:null,needsRead:false,blocked});
  if(!ask.canAnswer||ask.rewritten||!open||!ask.body)return no('not_answerable');
  if(ask.paneOnly||open.paneOnly)return no('pane_only');
  if(ask.form==='work'||open.form==='work')return no('work');
  const {title,question,options}=open;
  const recommended=options.filter(o=>o.text.includes('推奨'));
  if(recommended.length!==1||!/(?:（推奨）|\(推奨\))/.test(recommended[0].text))return no('recommendation');
  const prompts=[title,question,...options.map(o=>o.text)];
  const body=ask.body;
  if(prompts.some(sensitive)||askCodeLines(body).some(line=>production.test(line)))return no('production');
  const needsRead=turnCategory({kind:'ask',title,body})==='slack'||sensitive(body)||
    /^##[ \t]+全文[ \t]*#*\s*$|slack|送り先|返信先|宛先|投稿先|文面/im.test(body)||
    prompts.some(text=>/送|返信|投稿/.test(text));
  return {eligible:true,choice:recommended[0].id,needsRead,blocked:null};
}
