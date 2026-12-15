import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demoWorkspace} from '../dist/assets/demo-tour.js';
import {analyze} from '../dist/assets/engine.js';
import {ruleVersion} from '../dist/assets/deep-scan.js';
import {deliveryEvaluator} from '../dist/assets/delivery-metrics.js';
import {solvePurchase} from '../dist/assets/mix-solver.js';
import {supplierTrends,trendExample} from '../dist/assets/supplier-trends.js';

const data=file=>JSON.parse(readFileSync(new URL('../dist/data/'+file+'.json',import.meta.url)));
const fixture=()=>data('procurement-demo');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' differs from '+b);
test('compare all objectives with the same quotes, original quality and inventory',()=>{
  const {versions,runs}=demoWorkspace(fixture(),'sandbox');
  const {ids,task}=runs[0],ds=ids.map(id=>versions[id]);
  const rs=ds.map(d=>analyze(d,task));
  const prices=new Map(ds.map((d,i)=>[d.id,[20,44,90][i]]));
  const solve=(mode,budget=90)=>solvePurchase(ds,rs,task,prices,{mode,budget,versions});
  const cover=solve('budget'), quality=solve('quality'), full=solve('full');
  assert.deepEqual(cover.ids,ids.slice(0,2));
  assert.deepEqual([cover.cost,cover.netNew],[64,11]);
  close(cover.quality,(3*17/20+8*7/8)/11);
  assert.deepEqual(quality.ids,[ids[2]]);
  assert.deepEqual([quality.quality,quality.cost,quality.netNew],[1,90,6]);
  assert.ok(quality.score<cover.score);
  assert.deepEqual([full.cost,full.netNew,full.full],[154,17,true]);
  assert.deepEqual(solve('quality',0).ids,[]);
  assert.equal(solve('quality',0).quality,null);
});
test('quality excludes flagged rows only once and separates owned rows from defects',()=>{
  const row={language:'en',intent:'who',instruction:'How much?',response:'Ten'};
  const bad={...row,instruction:'Secret question',response:'somebody@example.com'};
  const assess=deliveryEvaluator({benchmarks:[bad.instruction],language:'en',procurement:{history:{rows:[row]}}});
  const r=assess({rows:[row,row,bad,{...row,response:''}]});
  assert.deepEqual(r,{total:4,clean:1,rate:.25,duplicates:2,eligible:3,duplicateRate:2/3,overlap:1,exact:1,ngram:0,pii:1});
  assert.equal(assess({rows:[]}).rate,null);
});
test('trend follows independent deliveries, separates rechecks and respects archive cutoffs',()=>{
  const state=trendExample(fixture());
  const first=supplierTrends(state,1)[0];
  assert.equal(first.deliveries.length,1);
  assert.equal(first.deliveries[0].purchase,null);
  assert.equal(first.recovered,0);
  const g=supplierTrends(state)[0];
  assert.deepEqual([g.firstPass,g.failed,g.recovered],[1/3,2,2]);
  assert.deepEqual(g.deliveries.map(d=>d.purchase.unit),[20/3,44/8,5]);
  assert.deepEqual(g.deliveries.map(d=>d.latest.status),['pass','pass','pass']);
  const again=structuredClone(state.runs.at(-1));
  again.n=6;again.purchase.batches[0].amount=0;
  state.runs.push(again);
  assert.equal(supplierTrends(state)[0].deliveries.length,3);
  assert.equal(supplierTrends(state)[0].deliveries.at(-1).purchase.unit,0);
  assert.equal(supplierTrends(state,5)[0].deliveries.at(-1).purchase.unit,5);
  again.purchase.batches[0].net_new=0;
  assert.equal(supplierTrends(state)[0].deliveries.at(-1).purchase.unit,null);
});
test('recheck uses original acceptance criteria even if the task changes',()=>{
  const state=trendExample(fixture());
  state.runs[1].task={...state.runs[1].task,minRows:100000};
  const revised=state.versions[state.runs[1].ids[0]];
  assert.equal(analyze(revised,state.runs[1].task).status,'block');
  assert.equal(supplierTrends(state,2)[0].recovered,1);
});
test('public audit totals, controls and all simulated bills reconcile',()=>{
  const {ruleVersion:v,audit:a,controls,sample,simulation:s}=data('squad-validation');
  assert.equal(v,ruleVersion);
  assert.deepEqual([a.rows,a.benchmark_rows,a.retained],[87599,10570,87450]);
  assert.equal(a.rows-a.retained,a.missing+a.duplicates+a.pii+a.benchmark+a.ngram);
  assert.deepEqual(controls,{exact:1,fragment:1,kept:1});
  assert.equal(s.batches.reduce((x,b)=>x+b.raw,0),sample.size);
  assert.equal(s.batches.reduce((x,b)=>x+b.owned,0),s.inventory);
  assert.equal(s.plans.length,12);
  for(const p of s.plans){
    const picked=s.batches.filter(b=>p.ids.includes(b.id));
    assert.equal(p.cost,picked.reduce((x,b)=>x+b.price,0));
    assert.equal(p.netNew,picked.reduce((x,b)=>x+b.retained-b.owned,0));
    close(p.quality,picked.reduce((x,b)=>x+(b.retained-b.owned)*b.quality,0)/p.netNew);
    if(p.mode!=='full')assert.ok(p.cost<=p.budget);
    else assert.equal(p.score,1);
    let score=0;
    for(const b of s.batches){
      const k=b.intent,gap=Math.max(0,s.goals[k]-(picked.includes(b)?b.retained:b.owned));
      assert.equal(gap,p.gaps[k]);
      score+=s.weights[k]*(1-gap/s.goals[k]);
    }
    close(p.score,score/Object.values(s.weights).reduce((x,w)=>x+w,0));
  }
});
