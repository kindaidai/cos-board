import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './answer-helpers.js';
import {openAsk,putAnswer} from '../src/answer/operations.js';
import {readAskRecords} from '../src/answer/store.js';
import {buildTimeline,timelineTaskIds} from '../src/judge/timeline.js';

const now=new Date('2026-11-30T12:00:00Z');
const at=m=>new Date(Date.UTC(2026,10,30,0,m)).toISOString();
const line=(m,state='working',seq=1,text='例')=>[seq,at(m).replace('.000',''),2,state,'private',text].join('\t');
const ask=(start,end)=>({open:{at:at(start)},answer:end==null?null:{at:at(end)}});
const seg=(start,end,state='you')=>({from:at(start),to:at(end),state});
const task=(lines=[],records=[])=>buildTimeline({now,ids:['A'],tasks:{A:{report:{kind:'text',text:lines.join('\n')},records}}}).tasks[0];

test('報告とメモを時刻・seq 順に並べ、状態のない先頭と長さゼロを除く',()=>{
  const result=task([line(10),line(20,'need-user',3),line(20,'done',2),line(30),line(35,'note'),
    line(40,'need-external'),line(50,'done'),line(720),line(721)]);
  assert.deepEqual(result.segments,[seg(10,20,'claude'),seg(20,30),seg(30,40,'claude'),seg(40,50,'external'),seg(50,720,'done')]);
  assert.deepEqual(result.marks.map(m=>m.kind),['report','done','report','report','note','report','done','report']);
  assert.equal(result.marks.at(-1).at,at(720));
  assert.deepEqual(result.events.map(e=>e.state),['working','done','need-external','note','working','need-user','done','working']);
  assert.deepEqual(result.events[0],{at:at(720),request:2,state:'working',text:'例'});
});

test('初報前も問いの間だけ待ち、空白を結合しない',()=>{
  assert.deepEqual(task([],[ask(1,2),ask(3,4)]).segments,[seg(1,2),seg(3,4)]);
  assert.deepEqual(task([line(660)],[ask(600,630)]).segments,[seg(600,630),seg(660,720,'claude')]);
});

test('重複・同時開閉・取り下げ後はその時点の報告に戻る',()=>{
  const withdrawn=ask(40,50);
  withdrawn.answer.withdrawn=true;
  const records=[ask(10,30),ask(20,40),withdrawn,ask(55,55),ask(65,60)];
  assert.deepEqual(task([line(-5),line(25,'need-external')],records).segments,
    [seg(0,10,'claude'),seg(10,50),seg(50,720,'external')]);
  assert.deepEqual(task([line(25,'need-user')],records).segments,[seg(10,50),seg(50,720,'claude')]);
  assert.deepEqual(task([line(-2)],[ask(-1)]).segments,[seg(0,720)]);
  assert.deepEqual(task([line(-2)],[ask(-1,0)]).segments,[seg(0,720,'claude')]);
  assert.deepEqual(task([],[ask(5,10),ask(6)]).segments,[seg(5,720)]);
});

test('最後の回答で過去の need-user を解除し、メモを飛ばして次の報告に従う',()=>{
  const lines=[line(12,'need-user'),line(30,'note',2),line(50,'need-external',3)];
  assert.deepEqual(task(lines,[ask(10,20),ask(15,30)]).segments,
    [seg(10,30),seg(30,50,'claude'),seg(50,720,'external')]);
  assert.deepEqual(task([line(-5,'need-user')],[ask(-6,-1)]).segments,[seg(0,720,'claude')]);
  assert.deepEqual(task([line(20,'need-user')],[ask(10,20)]).segments,[seg(10,720)]);
});

test('秒とミリ秒を数値で比較する',()=>{
  const record={open:{at:'2026-11-30T00:00:00Z'},answer:{at:'2026-11-30T00:00:00.100Z'}};
  assert.deepEqual(task([line(0)],[record]).segments,[
    {from:at(0),to:record.answer.at,state:'you'},{from:record.answer.at,to:at(720),state:'claude'}]);
});

test('記録の破損、番号の重複、一覧の失敗は報告行の失敗と区別',()=>{
  for(const records of [[{...ask(0,1),error:'秘密'}],[{...ask(0),ambiguous:true}],[{}],Object.assign([],{errors:['秘密']})]){
    const result=task([],records);
    assert.deepEqual(result.segments,[]);
    assert.equal(result.asksPartial,true);
    assert.equal(result.unreadable,0);
    assert.ok(!JSON.stringify(result).includes('秘密'));
  }
  assert.equal(task().asksPartial,false);
});

test('一時ディレクトリの open と answer を読み、回答で橙が終わる',async t=>{
  const {args,root}=await setup(t);
  await openAsk(args);
  await putAnswer({...args,choice:1,now:new Date(at(15))});
  const records=await readAskRecords(root,args.id);
  assert.deepEqual(task([],records).segments,[seg(0,15)]);
});

test('件数上限で古い状態を失わず、本文は文字単位で切る',()=>{
  const lines=Array.from({length:1001},(_,i)=>line(i?1:0,i?'note':'working',i+1,String(i)));
  const result=task(lines);
  assert.deepEqual(result.segments,[seg(0,720,'claude')]);
  assert.equal(result.marks.length,1000);
  assert.equal(result.marks[0].at,at(1));
  assert.equal(result.events.length,40);
  assert.equal(result.events.at(-1).text,'961');
  assert.equal(task(lines.slice(0,41)).events.at(-1).text,'1');
  assert.equal(task([line(5,'done',1,'😀'.repeat(1001))]).events[0].text,'😀'.repeat(1000)+'…');
});

test('読めない行を飛ばし、報告なしと全件失敗を区別',()=>{
  const invalid=[line(1).split('\t').slice(0,5).join('\t'),line(2,'bad')];
  const result=task([...invalid,line(3)]);
  assert.equal(result.unreadable,2);
  assert.equal(result.reports,'ok');
  assert.equal(result.events.length,1);
  assert.equal(task(invalid).reports,'unreadable');
  assert.equal(task().reports,'none');
});

test('画面のタスクだけを選び、窓外の時刻を返さず入力を保つ',()=>{
  const columns=['working','your-turn','external','lost','done','unlisted'].map(key=>({key,cards:[{kind:'task',id:key},{kind:'session'}]}));
  const ids=timelineTaskIds({columns,drafts:[{kind:'task',id:'draft'}]});
  assert.deepEqual(ids,['working','your-turn','external','lost']);
  const tasks=Object.assign(Object.create(null),{
    done:{},draft:{},working:{report:{kind:'missing'}},external:{report:{kind:'error',reason:'秘密'}},
    lost:{report:{kind:'text',text:line(-5000)},records:[ask(-5001,-5000)]}});
  const before=structuredClone({tasks,ids});
  for(const hours of [1,72]){
    const result=buildTimeline({tasks,ids,hours,now});
    assert.deepEqual(result.tasks.map(t=>t.id),ids);
    assert.deepEqual(result.tasks.map(t=>t.reports),['none','none','unreadable','ok']);
    assert.equal(result.windowStart,at(720-hours*60));
    assert.equal(result.generatedAt,at(720));
    assert.deepEqual(result.tasks[3].segments,[seg(720-hours*60,720,'claude')]);
    assert.doesNotMatch(JSON.stringify(result),/秘密|firstAt|2026-11-26/);
  }
  assert.deepEqual(structuredClone({tasks,ids}),before);
  assert.deepEqual(buildTimeline({tasks:null,ids,now}).tasks,[]);
});

test('常駐も時間の帯に含める',()=>{
  assert.deepEqual(timelineTaskIds({columns:[{key:'resident',cards:[{kind:'task',id:'A'}]}]}),['A']);
});
