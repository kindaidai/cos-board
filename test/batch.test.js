import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAskContract} from '../src/answer/ask-contract.js';
import {question} from './answer-helpers.js';
import {buildCosAsks} from '../src/judge/cos-asks.js';

const check=async(text=question,patch={})=>{
  const {batchAnswer}=await import('../src/judge/batch.js');
  const {value:open}=parseAskContract(text);
  return batchAnswer({body:text,form:open.form,canAnswer:true,...patch},open);
};
test('公開記録の2段落目と7個目以降の選択肢を検査する',async()=>{
  const seven=question.replace('（推奨）','')+'3. A\n4. B\n5. C\n6. D\n7. 決定(推奨)\n';
  assert.deepEqual(await check(seven),{eligible:true,choice:7,needsRead:false,blocked:null});
  for(const word of ['本番','プロダクション','Production','PROD','prd','返金','送金','請求']){
    for(const text of [question.replace('全文も保持',word),question.replace('選ぶ',word),seven+'8. '+word])
      assert.equal((await check(text)).blocked,'production');
  }
  assert.equal((await check(question+'## 判断の材料\nproduct')).needsRead,false);
});
test('作業・pane・未公開・書き換え・推奨の曖昧な札を除く',async()=>{
  for(const patch of [{form:'work'},{paneOnly:true},{canAnswer:false},{rewritten:true}])assert.equal((await check(question,patch)).eligible,false);
  for(const option of ['非推奨','推奨しない','通常'])
    assert.equal((await check(question.replace('はい（推奨）',option))).eligible,false);
  assert.equal((await check(question.replace('いいえ','別案（推奨）'))).eligible,false);
});
test('材料の本番コマンドは拒否、地の文や送信の確認は読了が必要',async()=>{
  for(const command of ['! prod apply','~~~\n本番\n~~~','```sh\nPRD\n```'])
    assert.equal((await check(question+'## 材料\n'+command)).blocked,'production');
  for(const word of ['## 全文','本番','返金','Slack','slack.com','送り先','返信先','宛先','投稿先','文面']){
    const result=await check(question+'## 材料\n'+word);
    assert.ok(result.eligible&&result.needsRead,word);
  }
  for(const word of ['送る','返信','投稿'])assert.ok((await check(question.replace('質問',word))).needsRead);
});
test('CoS は公開記録でまとめを判定し自動では閉じない',()=>{
  const open={...parseAskContract(question).value,session:'s',askSha256:'hash'};
  const source={lead:{kind:'text',text:'s'},records:[{number:1,open}],asks:{kind:'list',files:[{name:'1.md',source:{kind:'text',text:question},sha256:'hash'}]}};
  const {asks}=buildCosAsks({source,enabled:true,cos:{pane:'p',session:'s'},herdr:{ok:true,agents:[{pane_id:'p',agent:'claude',name:'cos'}]}});
  assert.equal(asks[0].batch.choice,1);
  assert.equal(asks[0].merge,undefined);
});
