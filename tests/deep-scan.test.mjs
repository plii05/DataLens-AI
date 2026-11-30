import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scanRows,cleanRows,maskText} from '../dist/assets/deep-scan.js';

const demo = JSON.parse(readFileSync(new URL('../dist/data/quality-demo.json',import.meta.url)));
const rows = demo.datasets[0].rows;
test('synthetic fixture exposes verified row-level findings',()=>{
  const s = scanRows(rows,demo.task.benchmarks);
  for (const kind of ['missing','exact','fuzzy','benchmark','ngram','pii','toxicity','bias','garbled']) assert.ok(s.totals[kind] > 0,kind);
  assert.equal(s.rows[1].nearLine,1);
  assert.equal(s.rows[2].nearLine,1);
  assert.equal(s.rows[4].benchmarkIndex,0);
  assert.equal(s.rows[4].gram.split(' ').length,13);
  assert.equal(s.stats.bins.reduce((n,b)=>n+b.count,0),rows.length);
  assert.ok(s.stats.distinct2>0 && s.stats.distinct2<=1);
  assert.ok(s.stats.p95>=s.stats.p50);
});
test('cleaning preserves original rows, masks only recognized fields and records evidence',()=>{
  const s = scanRows(rows,demo.task.benchmarks);
  const cleaned = cleanRows(rows,s);
  assert.ok(rows[5].response.includes('customer@example.invalid'));
  assert.equal(cleaned.rows.length,rows.length-3);
  assert.deepEqual(cleaned.changes.filter(c=>c.action==='remove').map(c=>c.line),[2,9,15]);
  assert.deepEqual(cleaned.changes.filter(c=>c.action==='mask').map(c=>c.line),[6,7]);
  assert.equal(scanRows(cleaned.rows).totals.pii,0);
  assert.ok(cleaned.rows.some(r=>r.id==='Q-3'));
});
test('empty, Chinese 13-gram, short prompts and integer limits',()=>{
  assert.equal(scanRows([]).stats.distinct1,0);
  const text='甲乙丙丁戊己庚辛壬癸子丑寅';
  const s=scanRows([{instruction:'问题'+text+'吗',response:'这是回答'}],[text],{maxTokens:3});
  assert.deepEqual(s.rows[0].kinds,['ngram','long']);
  assert.equal(scanRows([{instruction:'new short prompt',response:'ok'}],['short prompt']).totals.ngram,0);
  assert.throws(()=>scanRows([],[],{maxTokens:-1}));
  assert.equal(maskText('+86 13800138000 and 11010519491231002X'),'[PHONE] and [ID]');
});

test('PII gate counts raw rows once and masks identifiers in evidence', async () => {
  const {analyze} = await import('../dist/assets/engine.js');
  const first = {id:'mail@example.invalid', instruction:'Help', response:'Call +1 202-555-0147', language:'en',intent:'support'};
  const dataset = {...demo.datasets[0],rows:[first,{...first},{...first,response:''}]};
  const task = {...demo.task,minRows:1,benchmarks:['standalone'],maxPiiRows:2};
  const result = analyze(dataset,task);
  assert.equal(result.excluded.pii,3);
  assert.equal(result.status,'block');
  assert.equal(result.issues.filter(q=>q.kind==='pii')[0].detail,'敏感类别：EMAIL、PHONE');
  assert.ok(result.issues.every(q=>q.id==='[EMAIL]'));
  assert.equal(analyze(dataset,{...task,maxPiiRows:3}).status,'pass');
  assert.equal(analyze(dataset,{...task,maxPiiRows:null}).excluded.pii,undefined);
  assert.throws(()=>analyze(dataset,{...task,maxPiiRows:-1}));
});
