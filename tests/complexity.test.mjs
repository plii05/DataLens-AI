import assert from 'node:assert/strict';
import test from 'node:test';
import {classifyComplexity} from '../dist/assets/complexity.js';
import {analyze} from '../dist/assets/engine.js';
import {mapRows} from '../dist/assets/import.js';
import {parseGate} from '../dist/assets/gates.js';
import {scanRows} from '../dist/assets/deep-scan.js';

const task={name:'SFT',mode:'acceptance',minRows:1,maxOverlap:2,full:false,license:false,goals:{shipping:1},weights:{shipping:1},language:'en',benchmarks:['Dispute a benchmark delivery'],complexityMin:{shipping:{correction:1}},maxPiiRows:2};
const row={instruction:'Where is my parcel?',response:'Track it online.',intent:'shipping',language:'en'};
const batch={id:'a',key:'A',license:'',scope:'full',rows:[row]};

test('complexity derives from prompt and context with an explicit supplier-label override',()=>{
  assert.equal(classifyComplexity({...row,response:'A long explanation about compensation and errors'}).tier,'basic');
  assert.equal(classifyComplexity({...row,instruction:'如果已经发货，但是地址要修改怎么办？'}).tier,'reasoning');
  assert.equal(classifyComplexity({...row,context:'user: Original question\nassistant: Original answer'}).reason,'dialogue');
  assert.equal(classifyComplexity({...row,instruction:'包裹丢件了怎么赔付？'}).tier,'correction');
  const mapped=mapRows([{...row,难度:'多条件推理'}])[0];
  assert.deepEqual(classifyComplexity(mapped),{tier:'reasoning',source:'provided',reason:'label'});
  assert.deepEqual(scanRows([mapped]).rows[0].complexity,classifyComplexity(mapped));
});
test('scene floors exclude other scenes, duplicates, benchmark and screened PII; previews remain unresolved',()=>{
  const correction={...row,instruction:'My carrier charged twice'};
  const ds={...batch,rows:[row,{...correction,intent:'account'}, {...row,instruction:task.benchmarks[0]}, {...row,instruction:'Claim compensation',response:'a@example.com'}]};
  const r=analyze(ds,task);
  assert.equal(r.status,'pass'); assert.equal(r.complexityCounts.shipping.correction,0);
  assert.equal(analyze({...ds,scope:'preview'},task).status,'review');
  assert.equal(analyze({...ds,rows:[...ds.rows,{...correction,response:'file a claim'}]},task).status,'pass');
  const dup=analyze({...batch,rows:[correction,correction]},{...task,complexityMin:{shipping:{correction:2}}});
  assert.equal(dup.complexityCounts.shipping.correction,1); assert.equal(dup.status,'pass');
  assert.deepEqual(parseGate(JSON.stringify(task)).complexityMin,task.complexityMin);
  for (const value of [{account:{correction:1}},{shipping:{other:1}},{shipping:{correction:-1}}]) assert.throws(()=>parseGate(JSON.stringify({...task,complexityMin:value})));
});
