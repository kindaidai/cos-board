import {setImmediate as tick} from 'node:timers/promises';
import {DomNode,all} from './one-tap-helpers.js';

export async function showBoard(t,{turns,board}){
  const nodes={},events={};
  class Element extends DomNode{
    showModal(){this.open=true;}
    close(){this.open=false;}
    focus(){doc.activeElement=this;}
  }
  const doc=globalThis.document={hidden:true,createElement:tag=>new Element(tag),
    getElementById:id=>nodes[id]??=new Element('div'),
    addEventListener:(type,fn)=>{events[type]=fn;},
    querySelectorAll:selector=>selector==='.slack-mention'
      ?Object.values(nodes).flatMap(all).filter(n=>n.className==='slack-mention')
      :selector==='[data-focus-id]'?all(nodes.turns).filter(n=>n.dataset.focusId):[]};
  globalThis.window={addEventListener(){},getSelection:()=>null};
  const data=board??{generatedAt:new Date().toISOString(),ledger:{ok:true},drafts:[],columns:[],alerts:[],turns,canWrite:true,
    cosAsks:{asks:turns.map(turn=>({...turn,title:turn.summary,number:parseInt(turn.askFile),file:turn.askFile,body:'全文 '+turn.label,choices:[{id:1,text:'選択肢の全文（推奨）'}]}))}};
  t.mock.method(globalThis,'fetch',async path=>{
    if(path!=='/api/board')throw new Error(path);
    return {ok:true,json:async()=>structuredClone(data)};
  });
  t.after(()=>{doc.hidden=true;events.visibilitychange();delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js?'+encodeURIComponent(t.name));
  async function poll(){
    doc.hidden=false;events.visibilitychange();await tick();
    doc.hidden=true;events.visibilitychange();
  }
  await poll();
  return {nodes,doc,poll,data};
}
export const row=n=>({key:'ask:cos:'+n+'.md',kind:'ask',taskId:'cos',label:'cos-'+n,askFile:n+'.md',summary:'題'+n,title:'例',question:'',options:[],openId:'open',canAnswer:true});
