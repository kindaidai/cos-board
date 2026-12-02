import {createBrowserRegistry} from '../io/remote-browser.js';
import {normalizeRemote} from '../io/remote-config.js';
import {createPairCodes} from './pair-code.js';

export function createRemote({remote,directory,cosRoot,now,log,errorLog=console.error}) {
  let config=remote?normalizeRemote(remote):null,registry=null,initializing=null;
  const codes=createPairCodes({now});
  return {
    get config(){return config;},get registry(){return registry;},codes,
    initialize(port){
      if(!initializing)initializing=(async()=>{
        if(!config)return;
        try{registry=await createBrowserRegistry({directory,port,origin:config.origin,cosRoot,now,log});}
        catch{config=null;errorLog('リモート設定: state-dir を安全に使用できません');}
      })();
      return initializing;
    },
  };
}
