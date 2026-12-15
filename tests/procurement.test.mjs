import {test} from 'node:test';
import assert from 'node:assert/strict';
import {numericValue, assessOffer, procurementPage} from '../dist/assets/procurement.js';
const batch={id:'x',key:'A',version:1,source:'<supplier>',name:'<quote>',rows:[]};
const pass={id:'x',status:'pass',valid:[0,1],score:90,stages:[4,4,4,2]};
test('procurement handles zero, missing prices and quality gates',()=>{
  assert.equal(numericValue(''),null);
  assert.equal(numericValue('0'),0);
  assert.equal(numericValue('-1'),null);
  assert.equal(numericValue('101',100),null);
  assert.equal(assessOffer(pass,0,0,50).decision,'buy');
  assert.equal(assessOffer(pass,null,10,50).decision,'review');
  assert.equal(assessOffer(pass,20,5,50).decision,'negotiate');
  assert.equal(assessOffer(pass,20,10,80).decision,'negotiate');
  assert.equal(assessOffer({...pass,status:'block'},null,null,null).decision,'reject');
  assert.equal(assessOffer({...pass,status:'review'},0,10,50).decision,'review');
  assert.equal(assessOffer({...pass,valid:[]},20,10,50).unit,null);
});
test('batch display escapes imported names and sources',()=>{
  const html=procurementPage([batch],[pass]);
  assert.ok(html.includes('&lt;quote&gt;'));
  assert.ok(html.includes('&lt;supplier&gt;'));
  assert.ok(!html.includes('<supplier>'));
});

import {settlementAmount,settlementQuote,priceOf} from '../dist/assets/procurement.js';

test('progressive settlement pays only accepted net-new record ordinals in each band',()=>{
  const quote={mode:'increment',tiers:[{from:1,rate:2},{from:51,rate:1.5},{from:101,rate:1}]};
  // 400 delivered minus 300 already owned yields payment for 100 new records.
  assert.equal(settlementAmount(quote,100),175);
  assert.equal(settlementAmount(quote,101),176);
  assert.equal(settlementAmount(quote,0),0);
  assert.equal(settlementAmount(quote,null),null);
  assert.equal(settlementAmount({mode:'package',price:400},0),400);
  assert.equal(settlementAmount(400,0),400);
});

test('rechecked versions inherit both package prices and tier agreements; invalid rates stay unknown',()=>{
  const child={id:'v2',parent:'v1'};
  const versions={v1:{id:'v1'}};
  const task={procurement:{quotes:{v1:400},settlements:{v1:{mode:'increment',tiers:[{from:1,rate:5},{from:3,rate:0}]}}}};
  assert.equal(priceOf(child,task,versions),400);
  assert.equal(settlementAmount(settlementQuote(child,task,versions),4),10);
  assert.equal(settlementQuote(child,{procurement:{quotes:{v1:0}}},versions).price,0);
  const invalid=[[],[{from:1,rate:''}],[{from:2,rate:1}],[{from:1,rate:-1}],[{from:1,rate:1},{from:1,rate:2}]];
  for (const tiers of invalid) {
    task.procurement.settlements.v1.tiers=tiers;
    assert.equal(settlementQuote(child,task,versions),null);
  }
});

test('comparison quotes a net-new delivery against owned history and retains a package unit comparator',()=>{
  const rows=['old','new1','new2'].map(instruction=>({instruction,response:'r'}));
  const d={...batch,scope:'full',rows};
  const r={...pass,valid:[0,1,2],stages:[3,3,3,3]};
  const terms={mode:'increment',tiers:[{from:1,rate:2},{from:2,rate:1}]};
  const task={procurement:{history:{id:'owned',name:'Owned',rows:[rows[0]]},quotes:{x:12},settlements:{x:terms}}};
  const html=procurementPage([d],[r],'selection',task);
  for(const [name,value] of Object.entries({packageUnit:'4',added:'2',amount:'3',incremental:'1.5'})){
    assert.ok(html.includes('data-p-cell="'+name+'">'+value+'</span>'));
  }
});

test('filters do not change the invoice but do affect cost per trainable row',()=>{
  const benchmark='one two three four five six seven eight nine ten eleven twelve thirteen';
  const rows=['safe','extra '+benchmark].map(instruction=>({instruction,response:'r'}));
  const d={...batch,scope:'full',rows};
  const task={benchmarks:[benchmark],procurement:{history:{id:'owned',name:'Owned',rows:[]},quotes:{x:12}}};
  const html=procurementPage([d],[pass],'selection',task);
  for(const [key,value] of Object.entries({added:2,trainable:1,amount:12,incremental:6,trainingUnit:12})){
    assert.ok(html.includes('data-p-cell="'+key+'">'+value+'</span>'));
  }
});
