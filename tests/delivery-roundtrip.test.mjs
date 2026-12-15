import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mapRows,parseFile} from '../dist/assets/import.js';
import {trainingPool,trainingSplit,trainingFiles,formatTrainingRow} from '../dist/assets/training-export.js';
import {scanRows} from '../dist/assets/deep-scan.js';
import * as supplier from '../dist/assets/supplier.js';

const row={instruction:'Where is the parcel?',context:'Order 17',response:'It is at the depot.',intent:'shipping',language:'en',is_synthetic:false};
const entry=(instruction,line)=>({row:{...row,instruction},from:{dataset:'A',version:1,line,is_synthetic:false}});
test('ShareGPT and Alpaca round trip the prompt, context and answer; explicit mappings win',()=>{
  for (const fmt of ['ShareGPT','Alpaca']) {
    const output=formatTrainingRow(row,fmt);
    const [restored]=mapRows(parseFile(JSON.stringify(output)+'\n','train.jsonl'));
    assert.equal(restored.instruction,row.instruction);
    assert.equal(restored.context,row.context);
    assert.equal(restored.response,row.response);
    assert.equal(mapRows([{...output,override:'confirmed'}],{context:'override'})[0].context,'confirmed');
  }
  const [multi]=mapRows([{conversations:[{from:'human',value:'first'},{from:'gpt',value:'ok'},{from:'human',value:'second'},{from:'gpt',value:'done'}]}]);
  assert.equal(multi.context,'user: first\nassistant: ok');
  assert.equal(multi.instruction,'second');
  assert.equal(mapRows([{input:'standalone',output:'yes'}])[0].instruction,'standalone');
  assert.equal(mapRows([{instruction:'',input:'context',output:'answer'}])[0].instruction,'');
});
test('fragment and exact hits stay out of training and validation even with optional filters off',()=>{
  for (const target of ['one two three four five six seven eight nine ten eleven twelve thirteen','甲乙丙丁戊己庚辛壬癸子丑寅']){
    const entries=[entry(target,1),entry('Extra: '+target+'!',2),entry('An independent question',3)];
    const task={benchmarks:[target]};
    assert.equal(scanRows(entries.map(x=>x.row),task.benchmarks).totals.ngram,1);
    for(const filter of [true,false]){
      const pool=trainingPool(entries,task,filter);
      assert.equal(pool.records.length,1);
      assert.equal(pool.excluded.ngram,1);
      assert.deepEqual(pool.review.map(r=>r.line),[1,2]);
      const files=trainingFiles(trainingSplit(pool),{format:'ChatML'},{excluded:pool.excluded,review:pool.review},task);
      assert.ok(!JSON.stringify(files).includes(target));
      assert.equal(JSON.parse(files['dataset_manifest.json']).export_filters.benchmark_review.length,2);
    }
  }
});
test('external issue CSV masks contacts, keys and benchmark text even when PII gating is disabled',()=>{
  const email='sample@example.org',phone='+1-202-555-0146',key='sk-'+'r'.repeat(24);
  const prompt='First second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth last';
  const text=supplier.issueCSV([{key:'D',version:1,id:'v',rows:[{instruction:'Contact '+email+' '+key},{instruction:'Hint '+prompt}]}],
    [{id:'v',issues:[{kind:'pii',line:1,id:phone,detail:email},{kind:'field',line:2,id:'2',detail:'Missing answer'}]}],{benchmarks:[prompt]});
  for(const raw of [email,phone,key,prompt])assert.ok(!text.includes(raw));
  for(const marker of ['[EMAIL]','[PHONE]','[KEY]','[BENCHMARK]'])assert.ok(text.includes(marker));
});
test('ChatML round trip restores short benchmarks, Unicode and literal blank lines safely',()=>{
  const original={...row,instruction:'📦 Can I return it?',context:'Delivered yesterday.'};
  const chat=formatTrainingRow(original,'ChatML');
  const [recovered]=mapRows(parseFile(JSON.stringify(chat),'sample.jsonl'),{},'en');
  assert.equal(recovered.instruction,original.instruction);
  assert.equal(recovered.context,original.context);
  assert.equal(trainingPool([{row:recovered,from:{}}],{benchmarks:[original.instruction]}).records.length,0);
  for(const extra of [{},{instruction_chars:-1},{instruction_chars:2}]){
    const [external]=mapRows([{messages:chat.messages,...extra}]);
    assert.equal(external.instruction,chat.messages[0].content);
  }
});
