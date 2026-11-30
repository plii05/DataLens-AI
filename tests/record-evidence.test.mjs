import test from 'node:test';
import assert from 'node:assert/strict';
import {explicitRecords,supportingRecords,recordEvidence} from '../dist/assets/record-evidence.js';
const row={instruction:'Call 212-555-0144',response:'<reply>',id:'one',intent:'shipping'};
const batch={id:'b-2',key:'B',name:'Supplier B',version:2,parent:'b-1',rows:[row,row]};
test('version-specific citations resolve valid rows and report out-of-range references',()=>{
  assert.deepEqual(explicitRecords('Batch-B #2 与 B 第99条',[batch]),[
    {id:'b-2',line:2,available:true},{id:'b-2',line:99,available:false}
  ]);
  assert.deepEqual(explicitRecords('AB #1',[batch]),[]);
});
test('question-specific citations and duplicate comparisons do not expose private input',()=>{
  const result={id:batch.id,issues:[{kind:'duplicate',line:2,detail:'seen'},{kind:'pii',line:1,detail:'phone'}],valid:[0]};
  assert.deepEqual(supportingRecords([result],'有手机号吗'),[{id:'b-2',line:1}]);
  const html=recordEvidence(batch,2,result,{benchmarks:[]},{});
  assert.match(html,/data-line="1"/);assert.match(html,/\[PHONE\]/);
  assert.ok(!html.includes('212-555-0144'));assert.ok(!html.includes('<reply>'));
});
