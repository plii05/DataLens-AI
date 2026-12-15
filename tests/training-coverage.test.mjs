import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,portfolio,recommend} from '../dist/assets/engine.js';
import {solvePurchase} from '../dist/assets/mix-solver.js';
import {mixLineage} from '../dist/assets/provenance.js';
import {supplierTrends} from '../dist/assets/supplier-trends.js';
import {supplierHistory} from '../dist/assets/supplier.js';
import {trainingPool,trainingSplit,deliverySummary} from '../dist/assets/training-export.js';
import {scenarioEvidence} from '../dist/assets/scenario-summary.js';

const benchmark='What should a buyer do when the parcel has been delayed by several days?';
const task={language:'en',maxOverlap:0,benchmarks:[benchmark],minRows:1,goals:{shipping:6},weights:{shipping:1},
  procurement:{history:{rows:[]},quotes:{A:30,B:35}}};
const row=instruction=>({instruction,response:'Please contact support.',intent:'shipping',language:'en'});
const batch=id=>({id,key:id,name:id,supplier:'Vendor '+id,version:1,scope:'full',license:'Example',claimed:6,
  rows:Array.from({length:6},(_,i)=>row(id==='A'&&!i?'Related: '+benchmark:id+' delivery '+i))});
const ds=['A','B'].map(batch),rs=ds.map(d=>analyze(d,task));
const solve=(mode,budget)=>solvePurchase(ds,rs,task,new Map([['A',30],['B',35]]),{mode,budget});

test('default export eligibility determines fill, while offers still use contracted quantities',()=>{
  const a=solve('budget',30);
  const pool=trainingPool(mixLineage(ds,rs,a.ids,task).records,task);
  const delivery=deliverySummary(trainingSplit(pool),task);
  assert.equal(a.full,false);
  assert.equal(a.score,5/6);
  assert.deepEqual(a.gaps,delivery.remaining_gaps);
  assert.deepEqual([a.netNew,a.trainable,a.cost,a.usableUnit],[6,delivery.net_new,30,6]);
  assert.deepEqual(a.next.ids,['B']);
  assert.equal(portfolio(['A'],ds,rs,task).training.net_new,5);
  for(const mode of ['full','budget','quality'])assert.deepEqual(solve(mode,35).ids,['B']);
  assert.deepEqual(recommend(ds,rs,task),['B']);
  const [overview]=scenarioEvidence(task,ds,rs);
  assert.equal(overview.screening.ngram,1);
  assert.deepEqual([overview.added,overview.trainable,overview.target.adds],[6,5,5]);
});

test('filter history and prior rows after deduplication and before estimating coverage',()=>{
  const d=batch('B');
  const owned={...d.rows[0],intent:'__review__'};
  const t={...task,procurement:{history:{rows:[owned,row(benchmark)]}}};
  d.rows[1].response='sample@example.org';
  d.rows[2].intent='__review__';
  const results=[analyze(d,t)];
  const q={mode:'increment',tiers:[{from:1,rate:2}]};
  const a=solvePurchase([d],results,t,new Map([['B',q]]),{mode:'full'});
  const pool=trainingPool(mixLineage([d],results,['B'],t).records,t);
  assert.deepEqual([a.cost,a.netNew,a.trainable,a.gaps.shipping,a.initial.score],[10,5,3,3,0]);
  assert.equal(a.trainable,pool.records.length);
  assert.deepEqual(a.gaps,portfolio(['B'],[d],results,t).training.gaps);
});

test('history and trend count raw hits once per row with exact matches taking precedence',()=>{
  const d=batch('A');d.rows[1]=row(benchmark);d.rows[2]=row(benchmark);
  const state={versions:{A:d},runs:[{n:1,ids:['A'],at:'2026-12-15',task}]};
  const [history]=supplierHistory(state);
  const first=supplierTrends(state)[0].deliveries[0].first;
  assert.deepEqual([history.leakedRows,history.exact,history.ngram],[3,2,1]);
  assert.deepEqual([first.overlap,first.exact,first.ngram],[3,2,1]);
});
