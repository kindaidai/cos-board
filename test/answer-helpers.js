import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
export const question='# ask/1 選ぶ\n- 件: 表示方法の相談\n- 依頼: 2\n- 期限: 2026-12-01 09:00\n## 問い\n質問\n\n全文も保持\n## 選択肢\n1. **はい（推奨）**\n2. いいえ\n';
export async function setup(t) {
 const root=await mkdtemp(join(tmpdir(),'answer-test-'));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:50}));
 const dir=join(root,'tasks','DEMO-101','ask');await mkdir(dir,{recursive:true});
 await writeFile(join(dir,'1.md'),question);await writeFile(join(dir,'../lead'),'lead-session\n');
 await writeFile(join(root,'cos.state'),'session=cos-session\n');
 return {root,dir,args:{cosRoot:root,id:'DEMO-101',ask:1,actor:{role:'lead',session:'lead-session'},now:new Date('2026-11-30T00:00:00Z')}};
}

// 経過時間から状態を推測せず、原子的な記録が目的の状態になるまで待つ。
export async function waitUntil(predicate,{timeoutMs=10000}={}) {
 const {setTimeout:delay}=await import('node:timers/promises');
 const deadline=performance.now()+timeoutMs;
 do {
  try {const value=await predicate();if(value)return value;}catch(error){if(error.code!=='ENOENT')throw error;}
  await delay(10);
 } while(performance.now()<deadline);
 throw new Error(`条件を待ちましたが ${timeoutMs}ms 以内に満たされませんでした`);
}
