import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {solvePurchase,expansion} from '../dist/assets/mix-solver.js';
import {portfolio,analyze} from '../dist/assets/engine.js';
import {maskText} from '../dist/assets/pii.js';
import {priceOf} from '../dist/assets/procurement.js';

const row=(n,intent='x')=>({instruction:String(n),context:'',response:'answer',intent,language:'en'});
const batch=(id,numbers)=>({id,scope:'full',rows:numbers.map(n=>row(n))});
const results=ds=>ds.map(d=>({id:d.id,status:'pass',valid:d.rows.map((_,i)=>i)}));
test('exact solver beats cheapest gain ratio, avoids overlapping/history rows and reconciles with current portfolio',()=>{
  const ds=[batch('a',[0,1,2,3,4]),batch('b',[1,2,5]),batch('c',[3,4,6])];
  const rs=results(ds),task={goals:{x:7},weights:{x:1},procurement:{history:{rows:[row(0),row(0)]}}};
  const prices=new Map([['a',3],['b',3],['c',3]]);
  for(const mode of ['budget','full']) {
    const s=solvePurchase(ds,rs,task,prices,{mode,budget:6});
    assert.deepEqual(s.ids,['b','c']);assert.equal(s.cost,6);assert.equal(s.exact,true);assert.equal(s.historyCount,1);
    assert.equal(s.initial.score,1/7);assert.equal(s.full,true);assert.deepEqual(s.gaps,portfolio(s.ids,ds,rs,task).gaps);
  }
});
test('zero-priced lots, zero-weight required goals, missing prices and ties',()=>{
  const ds=[batch('free',[1]),batch('y',[2]),batch('noQuote',[3]),batch('preview',[4])];
  ds[1].rows[0].intent='y';ds[3].scope='preview';
  const rs=results(ds),task={goals:{x:1,y:1},weights:{x:1,y:0}}, prices=new Map([['free',0],['y',4],['preview',0]]);
  const budget=solvePurchase(ds,rs,task,prices,{mode:'budget',budget:0});
  assert.deepEqual(budget.ids,['free']);assert.equal(budget.full,false);
  assert.deepEqual(budget.excluded,['noQuote','preview']);
  assert.equal(solvePurchase(ds,rs,task,prices,{mode:'full'}).cost,4);
});
test('large search space is labelled greedy and infeasible targets remain visible',()=>{
  const ds=Array.from({length:10},(_,i)=>batch(String(i),[i]));
  const s=solvePurchase(ds,results(ds),{goals:{x:11},weights:{x:1}},new Map(ds.map(d=>[d.id,1])),{mode:'full'});
  assert.equal(s.exact,false);assert.equal(s.full,false);assert.equal(s.gaps.x,1);
});
test('semantic proxy, missing references, zero vectors and baseline quote inheritance',()=>{
  const embed=x=>({refund:[1,0],reimburse:[1,0],login:[0,1]}[x]??[0,0]);
  const res=expansion(['reimburse','login','?','LOGIN'],['refund'],embed);
  assert.equal(res.scored,2);assert.equal(res.novel,1);assert.equal(res.total,3);
  assert.equal(expansion(['refund'],[],embed).scored,0);
  const root=batch('b',[]),next={...root,id:'b2',parent:'b'};
  assert.equal(priceOf(next,{procurement:{quotes:{b:40}}},{b:root}),40);
});
test('after remediation the demo reaches full cover only at the recorded total cost',()=>{
  const {task,datasets}=JSON.parse(readFileSync(new URL('../dist/data/procurement-demo.json',import.meta.url)));
  const clean=datasets.map(d=>({...d,rows:d.rows.filter(r=>!task.benchmarks.includes(r.instruction)).map(r=>
    Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='string'?maskText(v):v]))
  )}));
  const rs=clean.map(d=>analyze(d,task));
  const s=solvePurchase(clean,rs,task,new Map(Object.entries(task.procurement.quotes)),{mode:'full'});
  assert.equal(s.full,true);assert.equal(s.cost,154);assert.equal(s.ids.length,3);
});

test('sliding budget and rectification eligibility change coverage and charges; shared records are billed once',()=>{
  const a=batch('a',[1,2]), b={...batch('b2',[2,3,4]),parent:'b',note:'深度清洗'}, ds=[a,b];
  const rs=results(ds), task={goals:{x:4},weights:{x:1},procurement:{history:{rows:[row(1)]}}};
  const rates=new Map([['a',1],['b2',{mode:'increment',tiers:[{from:1,rate:3},{from:2,rate:2}]}]]);
  const below=solvePurchase(ds,rs,task,rates,{budget:5});
  assert.deepEqual(below.ids,['a']);
  const cover=solvePurchase(ds,rs,task,rates,{budget:6});
  assert.equal(cover.full,true);
  assert.deepEqual(cover.steps,[{id:'a',added:1,trainable:1,cost:1,total:1},{id:'b2',added:2,trainable:2,cost:5,total:6}]);
  const blocked=solvePurchase(ds,rs,task,rates,{mode:'full',includeRectified:false});
  assert.deepEqual(blocked.excludedRevisions,['b2']);
  assert.equal(blocked.gaps.x,2);
});

test('greedy picks retain the displayed settlement order when an earlier quote absorbs duplicates',()=>{
  const early=batch('early',[0,1,2,3]),late=batch('late',[0,1,2,4]);
  const other=Array.from({length:7},(_,i)=>batch('unused'+i,[0]));
  const ds=[early,late,...other],task={goals:{x:5},weights:{x:1}};
  const rates=new Map(ds.map(d=>[d.id,d.id==='late'?3:d.id==='early'?{mode:'increment',tiers:[{from:1,rate:1}]}:100]));
  const s=solvePurchase(ds,results(ds),task,rates,{budget:7});
  assert.equal(s.exact,false);assert.equal(s.full,true);assert.deepEqual(s.ids,['early','late']);assert.equal(s.cost,7);
  assert.deepEqual(s.steps.map(x=>x.added),[4,1]);
});
