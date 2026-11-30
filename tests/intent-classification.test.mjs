import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {mapRows} from '../dist/assets/import.js';
import {assignIntent,browserScorer,prototypes,REVIEW_INTENT,shouldClassify} from '../dist/assets/classification.js';
const model=JSON.parse(readFileSync(new URL('../dist/data/intent-vectors.json',import.meta.url)));
const goals={shipping:1,billing:1,account:1,refund:1};
const score=browserScorer(prototypes(goals),model);
test('support vectors select bilingual prompts and abstain for out-of-domain or ambiguous records',()=>{
  for(const [prompt,expected] of [['where is my parcel','shipping'],['快递物流一直没到','shipping'],
    ['I forgot my passcode','account'],['How do I get my money back','refund'],['zxx zyyyy',REVIEW_INTENT]]){
    assert.equal(assignIntent({intent:''},score(prompt),model.version,'missing').intent,expected);
  }
  const ambiguous=assignIntent({intent:''},[{label:'billing',score:.8},{label:'refund',score:.79}],model.version,'audit');
  assert.equal(ambiguous.classification.reason,'ambiguous');
  assert.equal(ambiguous.intent,REVIEW_INTENT);
});
test('preserves explicit other and supplier labels, keeps both sides of a disputed decision',()=>{
  const [unlabeled, labeled]=mapRows([{input:'x'},{input:'y',intent:'other'}],{},'',true);
  assert.equal(shouldClassify(unlabeled,'missing'),true);
  assert.equal(shouldClassify(labeled,'missing'),false);
  const row={intent:'billing'};
  const audited=assignIntent(row,score('parcel delivery tracking'),model.version,'audit');
  assert.equal(audited.intent,REVIEW_INTENT);
  assert.equal(audited.classification.source_label,'billing');
  assert.equal(audited.classification.candidate,'shipping');
  assert.equal(audited.classification.reason,'disagreement');
  assert.equal(row.intent,'billing');
});
test('supports custom label descriptions and reserved key filtering',()=>{
  const labels=prototypes({webhooks:1,'__review__':2});
  assert.equal(labels.length,1);
  const custom=browserScorer(labels,model);
  assert.equal(assignIntent({intent:''},custom('webhooks'),model.version,'missing').intent,'webhooks');
});
