import {mountPermissionActions} from './permission-send.js';
import {copyButton} from './reading.js';

// 生の制御文字を画面へ通さず、行の区切りだけを残す。
const visibleScreen = text => text.split('\n').map(line=>line.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufffd\u{e0000}-\u{e007f}\p{Default_Ignorable_Code_Point}]/gu,char=>'U+'+char.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'))).join('\n');

// 原文は Markdown を通さず、テキストだけで描画する。
export function renderPermission({container,actions,permission,fallback,turn,onFocus,canOperateMac=true,canPermissionSend=false,onPermissionSend,permissionSendStore,clock,document}) {
  const node=(tag,className,text)=>{
    const value=document.createElement(tag);value.className=className;
    if(text!==undefined)value.textContent=text;
    return value;
  };
  let sendingView;
  const sendable=Boolean(canPermissionSend&&permission?.readable&&turn.permissionSend?.sendable);
  container.replaceChildren();
  if(actions){actions.replaceChildren();actions.hidden=false;}
  if(permission?.readable){
    container.append(node('p','permission-tool',permission.tool+(permission.origin?' · from the '+permission.origin+' agent':'')));
    if(permission.description.length){
      const description=node('section','permission-description');
      description.append(node('span','badge','説明'),node('p','permission-lines',permission.description.join('\n')));
      container.append(description);
    }
    const command=node('pre','permission-command',permission.command.join('\n'));
    const block=node('section','copy-block permission-command-block');
    block.append(command,copyButton(command,document));
    container.append(node('p','permission-count',`画面の ${permission.command.length} 行`),block,node('p','permission-lines',permission.notice.join('\n')));
    if(permission.mayWrap)container.append(node('p','permission-wrap','幅いっぱいの行は折り返しかもしれません'));
    const options=node('ol','permission-options');
    const labels={once:'今回だけ',widen:'許可を広げる',deny:'断る'};
    for(const option of permission.options){
      const item=node('li','permission-option '+option.kind);
      item.append(node('span','permission-option-text',`${option.number}. ${option.text}`),node('span','badge',labels[option.kind]));
      options.append(item);
    }
    if(sendable&&actions){const target=node('div','permission-send');actions.append(target);sendingView=mountPermissionActions({container:target,permission,turn,send:onPermissionSend,store:permissionSendStore,clock,document});}
    else actions?.append(node('p','permission-question',permission.question),options);
  } else {
    container.append(node('p','permission-reason',permission?.reason??'画面の全体は読めません。pane で確かめてください'),
      node('pre','permission-screen',visibleScreen(permission?.lines?.join('\n')??fallback??'')));
  }
  let button;
  if(actions&&canOperateMac){
    button=node('button','permission-focus','この pane に移って答える ↗');button.type='button';
    button.disabled=!turn.canFocus||!turn.workspace;
    button.addEventListener('click',()=>{if(!button.disabled)onFocus({workspaceId:turn.workspace.id,paneId:turn.paneId});});
    actions.append(button);

  }
  if(actions&&permission?.readable&&!sendable){actions.append(node('p','permission-hint','番号はターミナルで押します'));if(canPermissionSend)actions.append(node('p','permission-reason',turn.permissionSend?.reason??'ボードからは答えられません'));}
  let staleNotice;
  return {destroy(){sendingView?.destroy();},invalidate(message){
    sendingView?.invalidate(message);
    if(button){button.disabled=true;
    button.textContent='確認が変わりました。閉じて読み直してください';}
    if(!staleNotice){staleNotice=node('p','permission-stale');actions.append(staleNotice);}
    staleNotice.textContent=message;
  }};
}

// 同じ seq で画面が入れ替わることもあるため、内容も比較する。
export const permissionVersion=(turn,fallback='')=>turn ? JSON.stringify([turn.permissionSeq??null,turn.permission??null,turn.permission==null?fallback:null]) : null;
