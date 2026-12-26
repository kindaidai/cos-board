import {setImmediate as tick} from 'node:timers/promises';
import {DomNode,all} from './one-tap-helpers.js';

export async function showBoard(t,turns,send){
  const nodes={},events={};
  class Element extends DomNode{
    showModal(){this.open=true;}
    close(){this.open=false;}
    focus(){doc.activeElement=this;}
  }
  const doc=globalThis.document={hidden:true,createElement:tag=>new Element(tag),
    getElementById:id=>nodes[id]??=new Element('div'),
    addEventListener:(type,fn)=>{events[type]=fn;},
    querySelectorAll:selector=>selector==='[data-focus-id]'?all(nodes.turns).filter(n=>n.dataset.focusId):[]};
  globalThis.window={addEventListener(){},getSelection:()=>null};
  let data;
  t.mock.method(globalThis,'fetch',async(path,options)=>path==='/api/board'?
    data===null?{status:401,json:async()=>({code:'pair_required'})}:{ok:true,json:async()=>data}:
    path==='/api/pair'?{status:204}:send(path,JSON.parse(options.body)));
  t.after(()=>{doc.hidden=true;events.visibilitychange();delete globalThis.document;delete globalThis.window;});
  await import('../public/board.js?'+encodeURIComponent(t.name));
  async function poll(rows,canWrite=true){
    const asks=rows?.map(turn=>({...turn,title:turn.summary,number:parseInt(turn.askFile),file:turn.askFile,body:'全文 '+turn.label,choices:[{id:1,text:'選択肢の全文（推奨）'}]}));
    data=rows===null?null:{generatedAt:new Date().toISOString(),ledger:{ok:true},drafts:[],columns:[],alerts:[],turns:rows,cosAsks:{asks},canWrite};
    doc.hidden=false;events.visibilitychange();await tick();
    doc.hidden=true;events.visibilitychange();
  }
  await poll(turns);
  return {nodes,doc,poll};
}
export const row=n=>({key:'ask:cos:'+n+'.md',kind:'ask',taskId:'cos',label:'cos-'+n,askFile:n+'.md',summary:'題'+n,title:'例',question:'',options:[],openId:'open',canAnswer:true});
