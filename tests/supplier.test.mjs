import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {supplierFeedback, supplierFeedbackFiles, supplierHistory} from '../dist/assets/supplier.js';

const {task,datasets}=JSON.parse(fs.readFileSync(new URL('../dist/data/procurement-demo.json',import.meta.url)));
const [a,b,c]=datasets;
const first={n:1,at:'2026-11-01',task,ids:datasets.map(d=>d.id)};

test('supplier notice uses real row ordinals and substitutes category markers in place of originals',()=>{
  const body=supplierFeedback(b,first);
  assert.equal(body.status,'block');
  const piiRows=body.rows.filter(row=>row.issues.some(q=>q.kind==='pii'));
  assert.equal(piiRows.length,1);
  assert.ok(piiRows[0].examples[0].after.endsWith('[PHONE]'));
  const markedLine=piiRows[0].line, raw=b.rows[markedLine-1];
  const files=supplierFeedbackFiles(b,first);
  assert.deepEqual(Object.keys(files).sort(),['issues.csv','notice.txt','redaction-examples.csv']);
  assert.ok(files['redaction-examples.csv'].includes('"'+markedLine+'"'));
  assert.ok(!JSON.stringify(files).includes(raw.instruction));
  assert.ok(!JSON.stringify(files).includes(raw.response));
  assert.ok(!JSON.stringify(files).includes('555-'));
  const f=supplierFeedback(a,first);
  assert.equal(f.counts.overlap,3);
  assert.equal(f.counts.historical,14);
});

test('supplier history counts first submissions only, preserves original standards and separates suppliers',()=>{
  const fixed={...a,id:'fixed',version:2,parent:a.id};
  const openedAgain={...a,id:'reopened-demo'};
  const newBatch={...a,id:'another',source:'vendor delivery',name:'Winter delivery',supplier:' VALUE DESK ',rows:[b.rows[0]]};
  const state={versions:Object.fromEntries([...datasets,fixed,openedAgain,newBatch].map(d=>[d.id,d])),runs:[
    first,{...first,n:2,task:{...task,maxOverlap:100},ids:[fixed.id,b.id,c.id]},
    {...first,n:3,ids:[openedAgain.id]},
    {...first,n:4,ids:[newBatch.id]}]};
  const h=supplierHistory(state,3);
  assert.equal(h.length,3);
  const value=h.find(p=>p.supplier==='Value Desk');
  assert.deepEqual([value.deliveries,value.meanDuplicateRate,value.leakedRows,value.firstPassRate],[1,.7,3,0]);
  assert.equal(h.find(p=>p.supplier==='Account Escalations').firstPassRate,1);
  assert.equal(supplierHistory(state,4).find(p=>p.supplier==='Value Desk').deliveries,2);
});
