import test from 'node:test';
import assert from 'node:assert/strict';
import {endpointFor,pickRows,goldRows,scoreBrowser} from '../dist/assets/browser-judge.js';
import {dimensions} from '../dist/assets/calibration.js';
import {changeJudge,judgeControls,preparePlan} from '../dist/assets/judge-panel.js';
const instruction='Please notify customer@example.com';
const response='This sentence repeats deliberately. This sentence repeats deliberately.';
const ds={id:'v1',name:'Fixture',rows:Array.from({length:12},(_,i)=>({instruction,context:'',response,intent:i===3?'rare':'common',private:'secret',human:{score:5}}))};
const plan=pickRows(ds,2),config={endpoint:'https://endpoint.example/v1',model:'replay',key:'test-secret'};
const ratings=()=>Object.fromEntries(dimensions.map(k=>[k,{score:k==='factual_accuracy'?null:5,reason:'Reviewed.'}]));
const mock=value=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(value)}}]}));
test('browser judge rejects credentials, query strings and non-loopback plaintext, normalizes Ollama and compatible service endpoints',()=>{
 assert.equal(endpointFor('http://localhost:11434'), 'http://localhost:11434/v1/chat/completions');
 assert.equal(endpointFor('https://host/a/v1/chat/completions/'),'https://host/a/v1/chat/completions');
 for(const url of ['http://remote','ftp://localhost','https://user@host','https://remote/v1?key=123','not a URL'])assert.throws(()=>endpointFor(url));
});
test('sample plan prioritizes sparse strata and stays deterministic, bounded to actual population',()=>{
 assert.equal(plan.rows[0].row.line,4);
 assert.deepEqual(plan,pickRows(ds,2));
 assert.equal(pickRows(ds,50).rows.length,12);
 assert.equal(new Set(pickRows(ds,50).rows.map(x=>x.row.line)).size,12);
});
test('preview identifies endpoint and actual lines, sends nothing and does not render a key',()=>{
 const ctx={ds:[ds],candidate:'v1',judgeCount:2};
 changeJudge(ctx,'demo');
 assert.match(judgeControls(ctx,''),/Batch-B/);
 changeJudge(ctx,'openai');ctx.web={...config};
 preparePlan(ctx,'sample');
 const html=judgeControls(ctx,'');
 assert.match(html,/https:\/\/endpoint.example\/v1\/chat\/completions/);
 assert.match(html,/Fixture #4/);assert.ok(!html.includes('test-secret'));
 changeJudge(ctx,'demo');assert.equal(ctx.pendingJudge,null);assert.equal(ctx.web.key,'');
});
test('gold judge only sends masked text, validates schema, handles null evidence and applies repeated-sentence deduction',async()=>{
 const rows=goldRows([ds],[{row:{dataset:'v1',line:1},human:{score:3}}]);
 let calls=0;
 const report=await scoreBrowser({rows,sampling:{method:'gold references'}},config,{fetchImpl:async(url,req)=>{
   calls++;
   assert.equal(req.redirect,'error');assert.equal(req.credentials,'omit');assert.equal(req.headers.Authorization,'Bearer test-secret');
   const body=JSON.parse(req.body),material=JSON.parse(body.messages[1].content);
   assert.deepEqual(Object.keys(material),['instruction','context','response']);assert.ok(material.instruction.includes('[EMAIL]'));assert.ok(!req.body.includes('customer@example.com'));
   return mock(ratings());
 }});
 assert.equal(calls,1);
 assert.equal(report.records[0].ratings.response_depth.score,4);
 assert.equal(report.records[0].raw_scores.response_depth,5);
 assert.equal(report.records[0].ratings.factual_accuracy.score,null);
 assert.ok(!JSON.stringify(report).includes('test-secret'));
 assert.throws(()=>goldRows([ds],[{row:{dataset:'v1',line:88}}]));
});
test('no automatic retry or redirection on provider, connectivity and schema errors',async()=>{
 let calls=0;
 await assert.rejects(scoreBrowser(plan,config,{fetchImpl:async()=>{calls++;return new Response('private error',{status:401});}}),/401/);assert.equal(calls,1);
 await assert.rejects(scoreBrowser(plan,config,{fetchImpl:async()=>{throw TypeError('failed');}}),/浏览器/);
 await assert.rejects(scoreBrowser(plan,config,{fetchImpl:async()=>mock({unexpected:true})}),/四维/);
 const bad=ratings();bad.logical_coherence.score=null;
 await assert.rejects(scoreBrowser(plan,config,{fetchImpl:async()=>mock(bad)}),/四维/);
});
