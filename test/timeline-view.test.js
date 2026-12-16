import test from 'node:test';
import assert from 'node:assert/strict';
import {axisView,bandView} from '../public/timeline-view.js';

const at=(minutes,seconds=0)=>new Date(Date.UTC(2025,11,31,12,minutes,seconds)).toISOString();
const window6={generatedAt:at(360),windowHours:6};
const segment=(from,to,state)=>({from,to,state});
const task={reports:'ok',segments:[],marks:[],events:[],unreadable:0,asksPartial:false};
const band=patch=>bandView({...task,...patch},window6);

test('実時刻で切り、1秒の橙を最後に描き、内訳は広げない',()=>{
  const v=band({segments:[
    segment(at(-360),at(-1),'external'),segment(at(-1),at(60),'claude'),
    segment(at(60),at(60,1),'you'),segment(at(60,1),at(120,10),'done'),
    segment(at(359,59),at(360),'you')],
    marks:[{at:at(-1),kind:'note'},{at:at(0),kind:'report'},{at:at(15,10),kind:'note'},{at:at(360),kind:'done'}]});
  assert.equal(v.minutes,360);
  assert.deepEqual(v.rects,[{x:0,w:60,state:'claude'},{x:60,w:60.2,state:'done'},
    {x:60,w:2,state:'you'},{x:358,w:2,state:'you'}]);
  assert.deepEqual(v.ticks,[{x:0,kind:'report'},{x:15.2,kind:'note'},{x:360,kind:'done'}]);
  assert.deepEqual(v.shares.map(s=>s.minutes),[60,0,60]);
  assert.equal(v.totals,'Claude の番 1 時間 · あなた待ち 1 分未満 · 完了 1 時間');
});

test('状態ごとの合算後に分へ丸める',()=>{
  const v=band({segments:[segment(at(0),at(0,40),'external'),segment(at(1),at(64),'claude'),
    segment(at(65),at(65,40),'external')]});
  assert.equal(v.totals,'Claude の番 1 時間 3 分 · 外部待ち 1 分');
});

test('正時線と軸の位置は共通で、12時間は日本時間の偶数時だけ表示',()=>{
  const w={generatedAt:at(370),windowHours:6};
  assert.deepEqual(bandView(task,w).hourLines,[50,110,170,230,290,350]);
  const axis=axisView(w);
  assert.deepEqual(axis.labels.map(l=>l.text),['22:00','23:00','00:00','01:00','02:00','03:00']);
  assert.equal(axis.labels[0].x,50);
  const wide=axisView({...w,windowHours:12});
  assert.equal(wide.minutes,720);
  assert.deepEqual(wide.labels.map(l=>l.text),['16:00','18:00','20:00','22:00','00:00','02:00']);
});

test('出来事は窓で切り、日本時間の大晦日と元日を区別',()=>{
  const events=['done','working','need-user','need-external','note','note'].map((state,i)=>
    ({state,at:at([360,180,179,100,0,-1][i]),text:String(i)}));
  const v=band({events});
  assert.deepEqual(v.events.map(e=>e.time),['03:00','00:00','12/31 23:59','12/31 22:40','12/31 21:00']);
  assert.deepEqual(v.events.map(e=>e.stateLabel),['完了','作業中','あなた待ち','外部待ち','メモ']);
  assert.equal(v.events[0].text,'0');
});

test('失敗・未報告・窓内なしと問いだけの帯を区別し、欠落を添える',()=>{
  for(const [v,state,message] of [
    [bandView(undefined,window6),'missing','履歴を取れません'],
    [band({reports:'unreadable'}),'unreadable','報告の記録を読めません'],
    [band({reports:'none'}),'empty','まだ報告がありません'],
    [band({}),'blank','この時間の記録はありません'],
    [band({reports:'none',segments:[segment(at(1),at(2),'you')]}),'ok','']]){
    assert.deepEqual([v.state,v.message],[state,message]);
    assert.equal(v.eventsMessage,['missing','unreadable'].includes(state)?message:'この時間の報告はありません');
  }
  assert.deepEqual(band({unreadable:2,asksPartial:true}).notes,['読めない行 2','問いの記録の一部を読めません']);
});
