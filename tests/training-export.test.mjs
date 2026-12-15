import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {trainingPool,trainingSplit,trainingFiles,formatTrainingRow} from '../dist/assets/training-export.js';
import {zipTextFiles} from '../dist/assets/training-zip.js';
const item=(instruction,intent='refund',n=1)=>({row:{instruction,response:'Answer '+n,context:'',intent,language:'en',is_synthetic:false},from:{line:n,dataset:'A',version:1}});
test('sampling caps a target ratio without oversampling, preserves full default, rejects negative settings',()=>{
  const raw=Array.from({length:10},(_,i)=>item('Question '+i,i<8?'refund':'shipping',i));
  const pool=trainingPool(raw);
  assert.equal(trainingSplit(pool).total,10);
  assert.equal(trainingSplit(pool,{weights:{refund:1,shipping:1}}).total,4);
  assert.equal(trainingSplit(pool,{weights:{refund:0,shipping:0}}).total,0);
  assert.throws(()=>trainingSplit(pool,{weights:{shipping:-1}}));
});
test('prompt groups cannot leak across train/val; large groups do not force most data into validation',()=>{
  const rows=Array.from({length:9},(_,i)=>item(i%2?'Order   lost':'ORDER LOST','shipping',i)).concat(item('Single'));
  const options={validationPercent:10,format:'ShareGPT',seed:123};
  const split=trainingSplit(trainingPool(rows),options);
  assert.equal(split.val.length,1);assert.equal(split.train.length,9);
  assert.equal(split.val[0].row.instruction,'Single');
  assert.deepEqual(trainingSplit(trainingPool([...rows].reverse()),options),split);
  assert.deepEqual(trainingSplit(trainingPool(rows.slice(0,9)),options).val,[]);
  const files=trainingFiles(split,options);
  const audit=files['lineage.jsonl'].trim().split('\n').map(JSON.parse);
  assert.equal(audit.length,10); assert.equal(audit[0].source.dataset,'A');
  assert.equal(JSON.parse(files['val.jsonl']).conversations[0].value,'Single');
});
test('quality exclusions include baseline, and length diagnostics separate added rows from history',()=>{
  const base=item('old');base.from.baseline=true;
  const bad=item('remove');bad.row.response='me@example.org';
  const pool=trainingPool([base,item('New'),item('unconfirmed','__review__'),item('benchmark'),bad],{benchmarks:['BENCHMARK'],language:'en'});
  assert.deepEqual(pool.excluded,{missing:0,review:1,benchmark:1,ngram:0,pii:1,language:0});
  assert.deepEqual(pool.lengths,{history:{n:1,sum:8},added:{n:1,sum:8}});
});
test('formats preserve user context, assistant response, and round-trip Chinese UTF-8 ZIP with valid checksums',async()=>{
  const row={instruction:'请退款',context:'已签收',response:'正在处理'};
  assert.deepEqual(formatTrainingRow(row,'Alpaca'),{instruction:row.instruction,input:row.context,output:row.response});
  const chat=formatTrainingRow(row,'ChatML');
  assert.equal(chat.messages[0].content,'请退款\n\n已签收');assert.equal(chat.messages[1].role,'assistant');
  const share=formatTrainingRow(row,'ShareGPT');assert.equal(share.conversations[1].from,'gpt');
  const sample={'train.jsonl':JSON.stringify(chat)+'\n','val.jsonl':'','来源.txt':'记录'};
  const zip=Buffer.from(await zipTextFiles(sample).arrayBuffer());
  const out=execFileSync('python',['-c','import io,sys,json,zipfile; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; print(json.dumps({k:z.read(k).decode() for k in z.namelist()}))'],{input:zip});
  assert.deepEqual(JSON.parse(out),sample);
});

test('training manifest matches the rows actually exported, including unknown origin and default weights',()=>{
  const rows=[item('A'),item('B'),item('C','shipping')];
  rows[0].row.is_synthetic=true;
  delete rows[1].row.is_synthetic;
  const options={seed:17,weights:{shipping:0},validationPercent:50,format:'ChatML',filterFlagged:false};
  const task={minRows:4,maxPiiRows:0,maxOverlap:2,complexityMin:{refund:{reasoning:2}},language:'en'};
  const split=trainingSplit(trainingPool(rows),options);
  const files=trainingFiles(split,options,{run:4},task);
  const m=JSON.parse(files['dataset_manifest.json']);
  assert.equal(m.split.seed,17);assert.equal(m.split.train_rows+m.split.validation_rows,2);
  assert.deepEqual(m.sampling.weights,{refund:2,shipping:0});
  assert.deepEqual(m.sampling.realized_shares,{refund:1,shipping:0});
  assert.equal(m.synthetic.all.share,null);
  assert.deepEqual([m.synthetic.all.minimum_share,m.synthetic.all.maximum_share],[0.5,1]);
  assert.equal(m.acceptance.max_sensitive_rows,0);
  assert.deepEqual(m.acceptance.minimum_complexity_by_scene,task.complexityMin);
  assert.equal(m.export_filters.filter_flagged_rows,false);
  assert.ok(files['manifest.json'] && files['lineage.jsonl']);
});
test('zero sampling weight cannot make a prompt with synthetic siblings validation-safe',()=>{
  const sibling=item('ＯＲＤＥＲ   lost','dropped',2);
  sibling.row.is_synthetic=true;
  const pool=trainingPool([sibling,item('order lost'),item('single','refund',3)]);
  const split=trainingSplit(pool,{weights:{dropped:0},validationPercent:50});
  assert.equal(split.eligibleGroups,1);
  assert.deepEqual(split.val.map(x=>x.row.instruction),['single']);
  assert.throws(()=>trainingSplit(pool,{seed:2**32}));
});
test('disabling flag filtering never puts benchmark, PII or oversized groups in validation',()=>{
  const bad=item('private');bad.row.response='a@example.org';
  const entries=[bad,item('benchmark'),item('unknown','__review__'),item('safe')];
  const split=trainingSplit(trainingPool(entries,{benchmarks:['BENCHMARK']},false),{validationPercent:50});
  assert.deepEqual(split.val.map(x=>x.row.instruction),['safe']);
  const many=[item('x'),item('x'),item('x'),bad];
  assert.equal(trainingSplit(trainingPool(many,{},false)).val.length,0);
});
