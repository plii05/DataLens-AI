import test from 'node:test';
import assert from 'node:assert/strict';
import {calibrate,dimensions,exampleSet,kappa} from '../dist/assets/calibration.js';
test('paired κ distinguishes perfect agreement, chance and degenerate marginals',()=>{
  assert.equal(kappa([[1,1],[5,5]]),1);
  assert.equal(kappa([[1,1],[1,5],[5,1],[5,5]]),0);
  assert.equal(kappa([[1,5],[5,1]]),-1);
  assert.equal(kappa([[2,2],[2,2]]),null);
});
test('gold calibration joins independent ratings by version and row, handles unknown facts',()=>{
  const gold=exampleSet(), result=calibrate(gold);
  assert.equal(result[1].n,35);assert.equal(result[1].missing,1);
  assert.ok(result[0].interval[0]<=result[0].kappa && result[0].interval[1]>=result[0].kappa);
  const report={records:gold.records.map(({row,model})=>({row,ratings:Object.fromEntries(dimensions.map(d=>[d,{score:model[d]}]))})).reverse()};
  assert.deepEqual(calibrate(gold,report),result);
  report.records.pop();assert.throws(()=>calibrate(gold,report));
  gold.records[0].row=gold.records[1].row;assert.throws(()=>calibrate(gold));
});
