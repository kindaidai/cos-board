import {randomInt,timingSafeEqual} from 'node:crypto';
const alphabet='ABCDEFGHJKMNPQRSTVWXYZ23456789';
export function createPairCodes({now=Date.now}={}) {
  let pending=null;
  return {
    issue(){
      const value=Array.from({length:8},()=>alphabet[randomInt(alphabet.length)]).join('');
      pending={value,expires:now()+300000,remaining:5};
      return {code:value.slice(0,4)+'-'+value.slice(4),expiresAt:new Date(pending.expires).toISOString()};
    },
    consume(code){
      if(!pending)return false;
      if(now()>=pending.expires){pending=null;return false;}
      const value=typeof code==='string'?code.replace(/[-\s]/g,'').toUpperCase():'';
      const match=value.length===8&&Buffer.byteLength(value)===8&&timingSafeEqual(Buffer.from(value),Buffer.from(pending.value));
      if(match){pending=null;return true;}
      if(--pending.remaining===0)pending=null;
      return false;
    },
    clear(){pending=null;},
  };
}
