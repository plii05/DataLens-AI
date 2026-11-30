import test from 'node:test';
import assert from 'node:assert/strict';
import {validateReport, renderReport} from '../dist/assets/model-report.js';

const ds=[{id:'v1',version:1,name:'A',rows:[{instruction:'<private> demo@example.com'}]}];
const ref={dataset:'v1',line:1};
const topics={projection:'pca',clustering:'HDBSCAN',groups:[{cluster:0,size:1,words:['<sample>']}],
  points:[{...ref,cluster:0,xy:[4,5]}]};
test('renders checked topic coordinates and escaped masked row previews',()=>{
  const report=validateReport(topics,ds,[]);
  const html=renderReport({ds,report,reportPage:0,cluster:'',run:{task:{benchmarks:[]}}});
  assert.match(html,/<circle cx="250.0" cy="110.0"/);
  assert.match(html,/&lt;private&gt;/);
  assert.doesNotMatch(html,/demo@example.com|<sample>/);
});
test('rejects unknown dataset references, invalid counts and mismatched benchmark order',()=>{
  assert.throws(()=>validateReport(topics,[],[]));
  assert.throws(()=>validateReport({...topics,groups:[]},ds,[]));
  const semantic={threshold:.9,duplicates:[],benchmarks:['A'],benchmark_neighbors:[{row:ref,benchmark_index:1,cosine:.92}]};
  assert.throws(()=>validateReport(semantic,ds,['B']));
  assert.equal(validateReport(semantic,ds,['A']).matches.length,1);
});
