// Run from the repository root. No raw records are published or written to dist.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {contentKey,norm,analyze} from '../dist/assets/engine.js';
import {benchmarkMatcher,scanRows,ruleVersion} from '../dist/assets/deep-scan.js';
import {piiCategories} from '../dist/assets/pii.js';
import {trainingPool} from '../dist/assets/training-export.js';
import {solvePurchase} from '../dist/assets/mix-solver.js';
import {deliveryEvaluator} from '../dist/assets/delivery-metrics.js';

const dir=process.argv[2];
if(!dir)throw Error('Usage: node scripts/validate_squad.mjs <dataset-directory> [--check]');
const hash=data=>createHash('sha256').update(data).digest('hex');
const sha256={train:'3527663986b8295af4f7fcdff1ba1ff3f72d07d61a20f487cb238a6ef92fd955',
  dev:'95aa6a52d5d6a735563366753ca50492a658031da74f301ac5238b03966972c9'};
function load(split) {
  const bytes=readFileSync(join(dir,split+'-v1.1.json'));
  assert.equal(hash(bytes),sha256[split],split+' source changed');
  return JSON.parse(bytes).data.flatMap(doc=>doc.paragraphs.flatMap(({context,qas})=>
    qas.map(q=>({id:q.id,instruction:q.question,context,response:q.answers[0]?.text||'',language:'en'}))));
}
const rows=load('train'),benchmarks=load('dev').map(r=>r.instruction);
const match=benchmarkMatcher(benchmarks), seen=new Set(), prompts=new Set(), kept=[];
const audit={rows:rows.length,benchmark_rows:benchmarks.length,missing:0,duplicates:0,repeated_prompts:0,
  benchmark:0,ngram:0,pii:0,retained:0};
for(const row of rows){
  const key=contentKey(row),prompt=norm(row.instruction),hit=match(prompt);
  const missing=!prompt||!norm(row.response),sensitive=piiCategories(row).length>0;
  if(missing)audit.missing++;
  if(seen.has(key))audit.duplicates++;
  if(prompts.has(prompt))audit.repeated_prompts++;
  if(hit)audit[hit.kind]++;
  if(sensitive)audit.pii++;
  if(!missing&&!seen.has(key)&&!hit&&!sensitive)kept.push(row);
  seen.add(key);prompts.add(prompt);
}
audit.retained=kept.length;
console.log(audit);
// Separate positive controls. These never enter the data or procurement figures.
const long=benchmarks.find(p=>match('Test prefix '+p)?.kind==='ngram');
const probe=[long,'Test prefix '+long,'zz independent probe 473'].map((instruction,i)=>({
  row:{instruction,response:'Answer'},from:{dataset:'control',line:i+1}}));
const control=trainingPool(probe,{benchmarks},false);
assert.deepEqual(control.records,[probe[2]]);
const sample=rows.map(row=>[hash(row.id),row]).sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,10000).map(([,row])=>row);
const {totals}=scanRows(sample,benchmarks);
const distinct=[...new Set(sample.map(r=>norm(r.instruction)))];
const lsa=JSON.parse(execFileSync(process.env.PYTHON||'python',['scripts/squad_lsa.py'],{
  input:JSON.stringify(distinct),encoding:'utf8',
  env:{...process.env,OPENBLAS_NUM_THREADS:'1',MKL_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}
}));
console.log('Sample',totals,lsa);
const scene=row=>norm(row.instruction).match(/^(who|when|where)\b/)?.[1]||'other';
const tagged=sample.map(row=>({...row,intent:scene(row)}));
const safe=new Set(kept.map(r=>r.id));
const cleaned=tagged.filter(r=>safe.has(r.id));
const inventory=cleaned.filter((_,i)=>i%10===0);
const weights={who:3,when:2,where:2,other:3}, scenes=Object.keys(weights);
const goals=Object.fromEntries(scenes.map(k=>[k,Math.floor(.8*cleaned.filter(r=>r.intent===k).length)]));
const task={goals,weights,benchmarks,language:'en',minRows:1,maxOverlap:0,maxPiiRows:0,
  procurement:{history:{rows:inventory}},full:true,license:true};
const prices=new Map([['A',30],['B',20],['C',15],['D',60]]);
const versions={}, assess=deliveryEvaluator(task), batches=[];
const datasets=scenes.map((intent,i)=>{
  const id='ABCD'[i], parent=id+'-raw';
  const original=tagged.filter(r=>r.intent===intent),rows=cleaned.filter(r=>r.intent===intent);
  versions[parent]={id:parent,rows:original};
  const metrics=assess(versions[parent]);
  batches.push({id,intent,raw:original.length,retained:rows.length,owned:inventory.filter(r=>r.intent===intent).length,
    quality:metrics.rate,price:prices.get(id)});
  return {id,key:id,parent,version:2,scope:'full',claimed:rows.length,rows,license:'CC BY-SA 4.0',note:'深度清洗'};
});
const results=datasets.map(d=>analyze(d,task));
assert.ok(results.every(r=>r.status==='pass'));
const plans=[];
for(const budget of [35,60,90,125])for(const mode of ['budget','quality','full']){
  const {ids,cost,score,quality,netNew,gaps,initial}=solvePurchase(datasets,results,task,prices,{mode,budget,versions});
  plans.push({budget,mode,ids,cost,score,quality,netNew,gaps,initial:initial.score});
}
const summary={dataset:'SQuAD 1.1',sha256,ruleVersion,audit,
  controls:{exact:control.excluded.benchmark,fragment:control.excluded.ngram,kept:control.records.length},
  sample:{size:sample.length,totals,lsa},simulation:{inventory:inventory.length,batches,goals,weights,plans}};
const file='dist/data/squad-validation.json';
if(process.argv.includes('--check'))assert.deepEqual(summary,JSON.parse(readFileSync(file)));
else writeFileSync(file,JSON.stringify(summary,null,2)+'\n');
console.log('Verified',file);
