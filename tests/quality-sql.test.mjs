import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {filterColumns,matchesFilter,openFilterDatabase} from '../dist/assets/quality-filter.js';

test('vendored WebAssembly SQL agrees with the offline predicate for composed conditions', async () => {
  // Emulate a module worker with local file transport. The database and its Wasm binary are real.
  const originalFetch=globalThis.fetch, originalProcess=globalThis.process;
  const scope={self:globalThis,location:new URL('http://localhost/quality-worker.js'),importScripts(){}};
  const prior=Object.fromEntries(Object.keys(scope).map(key=>[key,globalThis[key]]));
  Object.assign(globalThis,scope);
  globalThis.fetch=async (url,...args)=>String(url).startsWith('file:') ?
    new Response(await readFile(url)) : originalFetch(url,...args);
  try {
    globalThis.process=undefined;
    const rows=[
      {intent:'FINANCE',response:'😀'},
      {intent:"a'\"x,\nb",response:'two'},
      {intent:'finance',response:'longer text'},
    ].map((row,i)=>filterColumns(row,{line:i+1,kinds:[['exact','pii'],['fuzzy'],[]][i]}));
    const query=await openFilterDatabase(rows);
    for (const spec of [{},{unknown:true},{kind:'missing'},{limit:2,pii:true,duplicate:true,intents:['finance']},
      {limit:3,duplicate:true},{intents:["a'\"x,\nb"]},{intents:['unseen']}]) {
      assert.deepEqual(query(spec),rows.filter(r=>matchesFilter(r,spec)).map(r=>r.line));
    }
  } finally {
    globalThis.process=originalProcess;globalThis.fetch=originalFetch;
    for (const [k,v] of Object.entries(prior)) if(v===undefined) delete globalThis[k]; else globalThis[k]=v;
  }
});
