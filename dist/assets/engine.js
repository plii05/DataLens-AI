import {norm,contentKey,trainingCheck} from './record-rules.js';
import {maskText, piiCategories} from './pii.js';
import {classifyComplexity,countTier,tierNames} from './complexity.js';
export const labels={refund:'退款退货',shipping:'物流配送',account:'账户管理',billing:'账单支付',other:'其他'};
export const statuses={pass:'可入选',block:'需整改',review:'待核实'};
export const kinds={field:'字段缺失',language:'语言不符',duplicate:'内容重复',overlap:'评测重合',pii:'敏感信息'};
export const fmt=n=>Number(n).toLocaleString('en-US');
export {norm,contentKey};
export function analyze(d,t){
  const bench=new Set(t.benchmarks.map(norm).filter(Boolean)), seen=new Map(), hit=new Set(), issues=[], valid=[], counts=Object.create(null), excluded={field:0,language:0,duplicate:0,overlap:0};
  const piiLimit = t.maxPiiRows;
  if (piiLimit != null) {
    if (!Number.isSafeInteger(piiLimit) || piiLimit < 0) throw new RangeError('Invalid maxPiiRows');
    excluded.pii = 0;
  }
  const complexityCounts=Object.create(null);
  let fields=0,language=0;
  d.rows.forEach((r,i)=>{
    function issue(kind,detail){issues.push({kind,line:i+1,id:piiLimit == null ? (r.id||String(i+1)) : maskText(r.id||String(i+1)),detail});excluded[kind]++;}
    const categories = piiLimit != null ? piiCategories(r) : [];
    if (categories.length) issue('pii', '敏感类别：' + categories.join('、'));
    if(!norm(r.instruction)||!norm(r.response)){issue('field','缺少指令或回答');return;}
    fields++;
    if(t.language!=='any'&&norm(r.language)!==t.language){issue('language','记录语言：'+(r.language||'未知'));return;}
    language++;
    const key=contentKey(r);
    if(seen.has(key)){issue('duplicate','与第 '+seen.get(key)+' 条内容相同');return;}
    seen.set(key,i+1);valid.push(i);const intent=norm(r.intent)||'other';counts[intent]=(counts[intent]||0)+1;
    if(!bench.has(norm(r.instruction)) && !categories.length) {
      countTier(complexityCounts,intent,classifyComplexity(r).tier);
    }
    if(bench.has(norm(r.instruction))){hit.add(norm(r.instruction));issue('overlap','规范化指令与指定评测集完全一致');}
  });
  const failures=[],unknown=[],deviations=[];
  for (const [scene,limits] of Object.entries(t.complexityMin||{})) {
    for (const [tier,minimum] of Object.entries(limits)) {
      const n=complexityCounts[scene]?.[tier]||0;
      if(n<minimum) (d.scope==='preview'?unknown:deviations).push(scene+' · '+tierNames[tier][0]+'：'+n+' 条，最低要求 '+minimum+' 条');
    }
  }
  if (piiLimit != null && excluded.pii > piiLimit) failures.push('敏感信息 '+excluded.pii+' 条，上限 '+piiLimit+' 条');
  if(excluded.overlap>t.maxOverlap)failures.push('评测重合 '+excluded.overlap+' 条，上限 '+t.maxOverlap+' 条');
  if(valid.length<t.minRows){(d.scope==='preview'?unknown:failures).push('当前可用样本 '+valid.length+' 条，最低要求 '+t.minRows+' 条');}
  if(t.full&&d.scope!=='full')unknown.push('仅提供预览，需补交完整文件');
  if(t.license&&!d.license.trim())unknown.push('缺少授权说明，需补充来源材料');
  if(!bench.size)unknown.push('未指定评测集，重合情况待核实');
  for(const [scene,goal] of Object.entries(t.goals)) { const count=counts[scene]||0; if(count>0 && count<goal) deviations.push(scene+' '+count+' / '+goal); }
  const weight=Object.values(t.weights).reduce((a,b)=>a+b,0);
  const score=weight?Math.round(100*Object.keys(t.goals).reduce((s,k)=>s+t.weights[k]*Math.min((counts[k]||0)/t.goals[k],1),0)/weight):0;
  return {id:d.id,key:d.key,stages:[d.rows.length,fields,language,valid.length],issues,excluded,valid,counts,complexityCounts,hitPrompts:hit.size,deviations,failures,unknown,status:failures.length?'block':unknown.length?'review':'pass',score};
}
export function portfolio(ids,datasets,results,task,check=trainingCheck(task)){
  // Keep contractual counts intact for saved receipts. The forecast applies
  // the same default exclusions as the training package, before resampling.
  const training={counts:Object.create(null),owned:0,net_new:0};
  function project(row,owner){
    const {scene,reason}=check(row);
    if(reason)return;
    training.counts[scene]=(training.counts[scene]||0)+1;
    training[owner]++;
  }
  const seen=new Set(),counts=Object.create(null),steps=[];
  for(const row of task.procurement?.history?.rows || []) {
    const key=contentKey(row);
    if(seen.has(key)) continue;
    seen.add(key);project(row,'owned');
    const k=norm(row.intent)||'other';counts[k]=(counts[k]||0)+1;
  }
  for(const id of ids){
    const d=datasets.find(x=>x.id===id),m=results.find(x=>x.id===id);
    if(!d||!m||m.status!=='pass')continue;
    let added=0;const byIntent=Object.create(null);
    for(const i of m.valid){const row=d.rows[i],key=contentKey(row);
      if(seen.has(key))continue;seen.add(key);added++;project(row,'net_new');
      const intent=norm(row.intent)||'other';counts[intent]=(counts[intent]||0)+1;byIntent[intent]=(byIntent[intent]||0)+1;}
    steps.push({id,key:d.key,added,overlap:m.valid.length-added,byIntent});
  }
  const gapsFor=values=>Object.fromEntries(Object.entries(task.goals).map(([k,n])=>[k,Math.max(n-(values[k]||0),0)]));
  training.gaps=gapsFor(training.counts);
  return {total:seen.size,counts,steps,gaps:gapsFor(counts),training};
}
export function delta(oldD,oldR,newD,newR){
  function bag(d,m){
    const b=new Map();for(const i of m.issues){const r=d.rows[i.line-1];const key=JSON.stringify([i.kind,r.id||'',contentKey(r)]);b.set(key,(b.get(key)||0)+1);}return b;
  }
  const a=bag(oldD,oldR),b=bag(newD,newR);
  const missing=(x,y)=>[...x].reduce((s,[k,v])=>s+Math.max(v-(y.get(k)||0),0),0);
  return {fixed:missing(a,b),added:missing(b,a),unique:newR.valid.length-oldR.valid.length,overlap:newR.excluded.overlap-oldR.excluded.overlap,
    cover:Object.fromEntries([...new Set([...Object.keys(oldR.counts),...Object.keys(newR.counts)])].map(k=>[k,(newR.counts[k]||0)-(oldR.counts[k]||0)]))};
}
export function cleanRows(d,t){const set=new Set(t.benchmarks.map(norm).filter(Boolean));return d.rows.filter(r=>!set.has(norm(r.instruction)));}
export function ordered(results){const n={pass:0,review:1,block:2};return [...results].sort((a,b)=>n[a.status]-n[b.status]||b.score-a.score||a.key.localeCompare(b.key));}
export function report(task,datasets,rs){
 // Decision evidence can be shared without bundling the inventory or benchmark prompts.
 const {benchmarks,procurement,...criteria}=task;
 const history=procurement?.history;
 const summary={...criteria,benchmark_count:benchmarks.length,
   procurement:{currency:procurement?.currency??null,
     history:history?{id:history.id,version:history.version??1,row_count:history.rows.length}:null}};
 return {schema:2,task:summary,candidates:ordered(rs).map(r=>{const d=datasets.find(x=>x.id===r.id);return {key:d.key,name:d.name,version:d.version,source:d.source,scope:d.scope,claimed:d.claimed,license:d.license,review:d.review,stages:r.stages,status:r.status,score:r.score,counts:r.counts,complexityCounts:r.complexityCounts,excluded:r.excluded,hitPrompts:r.hitPrompts,failures:r.failures,deviations:r.deviations,unknown:r.unknown,issues:r.issues.map(i=>({...i,id:maskText(i.id)}))};})};
}
export function recommend(datasets,results,task){
  const chosen=[],eligible=ordered(results).filter(r=>r.status==='pass').map(r=>r.id);
  const assess=trainingCheck(task),cache=new WeakMap();
  const check=row=>{
    if(!cache.has(row))cache.set(row,assess(row));
    return cache.get(row);
  };
  let current=portfolio([],datasets,results,task,check).training;
  while(chosen.length<eligible.length){
    let best=null,gain=0;
    for(const id of eligible){
      if(chosen.includes(id))continue;
      const trial=portfolio([...chosen,id],datasets,results,task,check).training;
      const value=Object.keys(task.goals).reduce((s,k)=>s+(current.gaps[k]-trial.gaps[k])*task.weights[k]/task.goals[k],0);
      if(value>gain){gain=value;best={id,trial};}
    }
    if(!best)break;
    chosen.push(best.id);current=best.trial;
  }
  return chosen;
}
