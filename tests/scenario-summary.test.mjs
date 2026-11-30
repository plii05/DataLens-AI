import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {analyze} from '../dist/assets/engine.js';
import {scenarioEvidence} from '../dist/assets/scenario-summary.js';

test('procurement overview computes evidence from history and data, including blocked batches',()=>{
  const demo=JSON.parse(fs.readFileSync(new URL('../dist/data/procurement-demo.json',import.meta.url)));
  const {task,datasets}=demo;
  const [a,b,c]=scenarioEvidence(task,datasets,datasets.map(d=>analyze(d,task)));
  assert.deepEqual([a.overlap,a.total,a.result.excluded.overlap],[14,20,3]);
  assert.deepEqual(b.target,{scene:'shipping',gap:10,adds:8});
  assert.deepEqual(c.target,{scene:'account',gap:6,adds:6});
});
