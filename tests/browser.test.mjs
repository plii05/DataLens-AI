import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {analyze, cleanRows, delta, portfolio, recommend, ordered} from '../dist/assets/engine.js';
import {parseFile, mapRows} from '../dist/assets/import.js';
const {task,datasets}=JSON.parse(fs.readFileSync(new URL('../dist/data/demo.json',import.meta.url)));
const results=datasets.map(d=>analyze(d,task));const [a,b,c,d]=datasets;
test('isolates hard gates, preview uncertainty and soft score',()=>{
 assert.deepEqual(results.map(x=>x.status),['pass','block','review','pass']);
 assert.equal(ordered(results)[0].key,'A');assert.equal(results[2].unknown.length,2);
 assert.equal(results[1].hitPrompts,5);assert.equal(results[1].excluded.overlap,8);
});
test('reinspection retains lineage and recomputes each lost intent',()=>{
 const copy={...b,id:'B-2',parent:b.id,rows:cleanRows(b,task)},m=analyze(copy,task),v=delta(b,results[1],copy,m);
 assert.deepEqual([m.valid.length,m.excluded.overlap,m.status],[1532,0,'pass']);
 assert.deepEqual([v.fixed,v.added,v.unique,v.overlap],[8,0,-8,-8]);assert.equal(v.cover.refund,-3);
 assert.equal(b.rows.length,1552);
});
test('incremental combination and ordered recommendation',()=>{
 const p=portfolio([a.id,d.id],datasets,results,task);
 assert.deepEqual([p.total,p.steps[1].added,p.steps[1].overlap,p.steps[1].byIntent.refund],[1300,100,300,80]);
 assert.deepEqual(p.gaps,{refund:270,shipping:10,account:0,billing:0});
 assert.deepEqual(recommend(datasets,results,task),[a.id,d.id]);
 assert.equal(portfolio([b.id,c.id],datasets,results,task).total,0);
});
test('CSV quoting, row count and malformed file diagnostics',()=>{
 const rows=parseFile('\uFEFFprompt,answer\r\n"one, two","Line 1\nLine ""two"""\r\n','a.csv');
 assert.equal(rows.length,1);assert.equal(rows[0].answer,'Line 1\nLine "two"');
 assert.throws(()=>parseFile('a,a\n1,2','x.csv'));assert.throws(()=>parseFile('a,b\n1','x.csv'));
 assert.throws(()=>parseFile('{}\nwrong','x.jsonl'),/2/);assert.throws(()=>parseFile('[]','x.json'));
});
test('multiturn and Dolly field mapping preserve context, incomplete turns remain invalid',()=>{
 const mapped=mapRows([{instruction:'task',context:'facts',response:'answer'},{messages:[{role:'user',content:'one'},{role:'assistant',content:'two'},{role:'user',content:'three'},{role:'assistant',content:'four'}]},{messages:[{role:'user',content:'no answer'}]}],{},'en');
 assert.equal(mapped[0].context,'facts');assert.equal(mapped[1].context,'user: one\nassistant: two');assert.equal(mapped[1].instruction,'three');assert.equal(mapped[2].response,'');
 assert.equal(mapRows([{request:'hi',answer:'A'}],{instruction:'request'})[0].instruction,'hi');
});
test('empty benchmark never becomes a verified pass, preview below threshold is unknown',()=>{
 assert.equal(analyze(a,{...task,benchmarks:[]}).status,'review');
 assert.equal(analyze(c,{...task,minRows:9999}).status,'review');
});
test('normalized identifiers, unknown language, special category keys',()=>{
 const r={instruction:'Ｈello  there',response:'ok',language:'en',intent:'__proto__'};
 const m=analyze({...a,rows:[r,{...r,instruction:'hello there'}, {...r,language:''}]},{...task,benchmarks:['hello there'],minRows:1});
 assert.deepEqual(m.stages,[3,3,2,1]);assert.equal(m.excluded.overlap,1);assert.equal(m.counts['__proto__'],1);
});

test('language changes localize legacy run evidence without modifying data',async()=>{
 const {tr,message,eventLabel,evidenceLabel,setPreference}=await import('../dist/assets/locale.js');
 const values=new Map(),root={lang:'zh-CN',dataset:{theme:'light'}},meta={};
 const original=JSON.stringify(b);
 try{
  globalThis.document={documentElement:root,querySelector:()=>meta};
  globalThis.localStorage={setItem:(key,value)=>values.set(key,value)};
  setPreference('language','en');
  const metrics=analyze(b,task);
  assert.equal(evidenceLabel(metrics.failures[0]),'8 benchmark overlaps; limit: 0');
  assert.equal(eventLabel('整改复检 B v2'),'Rechecked B v2');
  assert.equal(message('当前覆盖意图：{intents}',{intents:'退款专用'}),'Coverage: 退款专用');
  assert.equal(eventLabel('自定义记录'),'自定义记录');
  setPreference('theme','dark');
  assert.equal(values.get('datalens.appearance.language'),'en');
  assert.equal(values.get('datalens.appearance.theme'),'dark');
  setPreference('language','zh-CN');
  assert.equal(tr('候选对比'),'候选对比');
  assert.equal(root.dataset.theme,'dark');
  assert.equal(JSON.stringify(b),original);
 }finally{delete globalThis.document;delete globalThis.localStorage;}
});

test('first paint restores appearance or follows system theme when it has no saved value',async()=>{
 const {runInNewContext}=await import('node:vm');
 const script=fs.readFileSync(new URL('../dist/assets/preferences.js',import.meta.url),'utf8');
 function boot(saved,systemDark){
  const root={dataset:{}},meta={};
  runInNewContext(script,{window:{matchMedia:()=>({matches:systemDark})},
   document:{documentElement:root,querySelector:()=>meta},
   localStorage:{getItem:key=>saved[key.split('.').at(-1)]}});
  return [root.lang,root.dataset.theme];
 }
 assert.deepEqual(boot({},true),['zh-CN','dark']);
 assert.deepEqual(boot({language:'en',theme:'light'},true),['en','light']);
 assert.deepEqual(boot({language:'en',theme:'dark'},false),['en','dark']);
});
