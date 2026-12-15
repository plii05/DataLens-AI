import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze,report} from '../dist/assets/engine.js';
import {demoWorkspace} from '../dist/assets/demo-tour.js';
import {purchaseReceipt,appliedReceipt} from '../dist/assets/purchase-audit.js';
import {assessOffer,settlementQuote} from '../dist/assets/procurement.js';
import {scenarioEvidence} from '../dist/assets/scenario-summary.js';
import {solvePurchase} from '../dist/assets/mix-solver.js';

const fixture=JSON.parse(readFileSync(new URL('../dist/data/procurement-demo.json',import.meta.url)));
function sandbox(){
  const {runs,versions}=demoWorkspace(fixture,'sandbox'),{task,ids}=runs[0];
  const ds=ids.map(id=>versions[id]),rs=ds.map(d=>analyze(d,task));
  return {versions,task,ids,ds,rs};
}
test('post-check estimates match the actual remediated versions and preserve rejected input',()=>{
  const {datasets,task}=fixture, snapshot=structuredClone(fixture);
  const results=datasets.map(d=>analyze(d,task));
  const preview=scenarioEvidence(task,datasets,results);
  assert.deepEqual(preview.map(x=>[x.forecast,x.added,x.unit]),[[true,3,20/3],[true,8,5.5],[false,6,15]]);
  const w=sandbox(),actual=purchaseReceipt(w.ds,w.rs,w.ids,w.task,w.versions);
  assert.deepEqual(actual.batches.map(x=>x.net_new),preview.map(x=>x.added));
  assert.deepEqual(fixture,snapshot);
  const evidence=report(task,datasets,results);
  assert.equal(evidence.task.procurement.history.row_count,14);
  assert.equal(evidence.task.benchmark_count,task.benchmarks.length);
  assert.equal(evidence.task.benchmarks,undefined);
  assert.equal(evidence.task.procurement.history.rows,undefined);
});
test('package affordability uses net new, and incomplete quotes stay unknown',()=>{
  const {versions,task,ids,ds,rs}=sandbox();
  assert.equal(assessOffer(rs[0],20,5,80,3).decision,'negotiate');
  assert.equal(assessOffer(rs[0],20,5,80,0).decision,'review');
  const purchase=purchaseReceipt(ds,rs,ids,task,versions);
  assert.deepEqual([purchase.owned,purchase.net_new,purchase.total_cost],[14,17,154]);
  task.procurement.quotes[ids[0]]=null;
  assert.equal(appliedReceipt(ds,rs,ids,{task,purchase},versions).total_cost,154);
  assert.equal(appliedReceipt(ds,rs,ids.slice().reverse(),{task,purchase},versions).total_cost,null);
  assert.equal(purchaseReceipt(ds,rs,ids,task,versions).cost_per_net_new,null);
  task.procurement.quotes[ids[0]]=0;
  assert.equal(purchaseReceipt(ds,rs,ids,task,versions).total_cost,134);
});
test('tier bills depend on earlier purchases, not the nominal batch length',()=>{
  const {versions,task,ds,ids}=sandbox();
  ds[0].rows.push(ds[1].rows[0]);ds[0].claimed++;
  task.procurement.settlements[ds[1].parent].mode='increment';
  const rs=ds.map(d=>analyze(d,task));
  const receipt=order=>purchaseReceipt(ds,rs,order,task,versions);
  assert.equal(receipt(ids).batches[1].amount,40);
  assert.equal(receipt([ids[1],ids[0]]).batches[0].amount,45);
});
test('budget jumps skip dominated mixes and can replace a batch',()=>{
  const {versions,task,ds,rs,ids}=sandbox();
  const prices=new Map(ds.map(d=>[d.id,settlementQuote(d,task,versions)]));
  const plan=budget=>solvePurchase(ds,rs,task,prices,{budget,versions});
  assert.deepEqual(plan(90).ids,ids.slice(0,2));
  assert.equal(plan(90).cost,64);
  assert.equal(plan(90).next.cost,134);
  assert.deepEqual(plan(133).next.ids,ids.slice(1));
  assert.equal(plan(134).next.cost,154);
  assert.equal(plan(154).next,null);
});
