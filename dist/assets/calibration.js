import {language} from './locale.js';
import {esc, pane, table, td} from './ui.js';
const t=(zh,en)=>language()==='en'?en:zh;
export const dimensions=['instruction_following','factual_accuracy','logical_coherence','response_depth'];
const names=[['指令遵循','Instruction following'],['事实准确性','Factual accuracy'],['逻辑连贯性','Logical coherence'],['回答完整性','Response depth']];
export function kappa(pairs) {
  if(!pairs.length) return null;
  const human=[0,0,0,0,0], model=[0,0,0,0,0];
  let same=0;
  for(const [h,m] of pairs){human[h-1]++;model[m-1]++;same+=Number(h===m);}
  const n=pairs.length;
  const expected=human.reduce((v,x,i)=>v+x*model[i],0);
  return expected===n*n ? null : (same*n-expected)/(n*n-expected);
}
function interval(pairs) {
  let seed=4242;
  const stats=[];
  for(let i=0;i<1000;i++){
    const sample=pairs.map(()=>{
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      return pairs[Math.floor(seed/4294967296*pairs.length)];
    });
    const value=kappa(sample);
    if(value!==null)stats.push(value);
  }
  stats.sort((a,b)=>a-b);
  return stats.length>=950?[stats[Math.floor((stats.length-1)*.025)],stats[Math.ceil((stats.length-1)*.975)]]:null;
}
function identifier(row) {
  if(!row || typeof row.dataset!=='string'||!row.dataset.trim()||!Number.isSafeInteger(row.line)||row.line<1)
    throw Error(t('每条评分须包含数据版本 ID 和从 1 开始的行号。','Each rating needs a dataset version ID and a positive row number.'));
  return JSON.stringify([row.dataset,row.line]);
}
function scores(value) {
  if(!value||typeof value!=='object'||!dimensions.every(k=>Object.hasOwn(value,k)&&(value[k]===null||(Number.isInteger(value[k])&&value[k]>=1&&value[k]<=5))))
    throw Error(t('四个维度都须填写 1–5 整数或 null。','Each dimension must contain an integer from 1 to 5 or null.'));
  return value;
}
export function validateGold(gold) {
  if(!Array.isArray(gold?.records)||gold.records.length<30||gold.records.length>50)
    throw Error(t('请提供 30–50 条独立人工标注。','Provide 30–50 independently rated records.'));
  const seen=new Set();
  for(const r of gold.records){
    const id=identifier(r?.row);
    if(seen.has(id))throw Error(t('金标准含重复记录。','Duplicate reference in gold set.'));
    seen.add(id);
    scores(r.human);
  }
}
export function calibrate(gold,report) {
  validateGold(gold);
  const lookup=new Map(), values=dimensions.map(()=>[]);
  if(report){
    if(!Array.isArray(report.records))throw Error(t('裁判报告格式错误。','Invalid judge report.'));
    for(const r of report.records){
      const id=identifier(r.row);
      if(lookup.has(id))throw Error(t('裁判报告含重复记录。','Duplicate reference in judge report.'));
      lookup.set(id,scores(Object.fromEntries(dimensions.map(k=>[k,r.ratings?.[k]?.score]))));
    }
  }
  for(const r of gold.records){
    const id=identifier(r.row);
    const h=r.human;
    const m=report?lookup.get(id):r.model && scores(r.model);
    if(!m)throw Error(t('缺少同一版本、同一行的模型评分。','Missing model ratings for a gold-set record in this dataset version.'));
    dimensions.forEach((k,i)=>{if(h[k]!==null&&m[k]!==null)values[i].push([h[k],m[k]]);});
  }
  return values.map((pairs,i)=>{
    const value=kappa(pairs), n=pairs.length;
    return {dimension:dimensions[i],n,missing:gold.records.length-n,kappa:value,
      agreement:n?pairs.filter(([h,m])=>h===m).length/n:null,
      interval:value!==null&&n>=5?interval(pairs):null};
  });
}
export function exampleSet(){
  // Deliberately constructed human/model pairs, never presented as measured model scores.
  return {illustrative:true,records:Array.from({length:36},(_,i)=>{
    const human={},model={};
    dimensions.forEach((k,j)=>{
      human[k]=(i+2*j)%5+1;
      model[k]=i%(4+j)===0?(human[k]%5+1):human[k];
    });
    if(i===2)model.factual_accuracy=null;
    return {row:{dataset:'illustrative-v1',line:i+1},human,model};
  })};
}
export function calibrationPanel(ctx){
  const intro='<p>'+t('使用同一批 30–50 条独立人工标注和模型评分。按数据版本及行号配对，逐维计算未加权 Cohen’s κ。','Pair 30–50 independent human ratings with model ratings by version and row. Each dimension reports unweighted Cohen’s κ.')+'</p>';
  const files='<div class="actions"><label class="field">'+t('人工金标准 JSON','Human gold JSON')+'<input data-cal-gold type="file" accept=".json"></label><label class="field">'+t('配套裁判报告 JSON（如金标准未含模型分）','Judge report JSON (for human-only gold)')+'<input data-cal-model type="file" accept=".json"></label></div>';
  const buttons='<div class="actions"><button type="button" data-model="cal-demo">'+t('计算示例一致性','Try illustrative ratings')+'</button><button type="button" data-model="cal-template">'+t('下载配对格式示例','Download paired example')+'</button></div>';
  const direct=['ollama','openai'].includes(ctx.judgeMode);
  const blind=ctx.calGold&&!ctx.calIllustrative&&!ctx.archived&&(direct||(ctx.local&&ctx.status?.available&&ctx.judgeMode==='backend')) ?
    '<button type="button" data-model="'+(direct?'web-gold':'cal-score')+'" '+(ctx.busy?'disabled':'')+'>'+t('用所选模型盲评金标准记录','Review gold references with the selected model')+'</button><p class="sub">'+t('仅发送引用记录的脱敏正文，不发送人工分数。','Only the masked source text is sent. Human scores stay out of the prompt.')+'</p>' : '';
  let output='';
  if(ctx.calResult){
    const rows=ctx.calResult.map((m,i)=>td(esc(t(...names[i])),m.n,m.missing,m.agreement==null?'—':(100*m.agreement).toFixed(1)+'%',m.kappa==null?'—':m.kappa.toFixed(3),m.interval?m.interval.map(x=>x.toFixed(3)).join(' … '):'—'));
    output='<p class="note">'+(ctx.calIllustrative?t('构造评分示例 · 用于演示计算。','Constructed ratings for demonstration.'):t('来自已导入评分。','Computed from imported ratings.'))+'</p>'+table([t('维度','Dimension'),t('配对数','Pairs'),t('缺失','Missing'),t('完全一致','Exact agreement'),'Cohen’s κ','95% CI'],rows)+'<p class="sub">'+t('区间由逐行配对 bootstrap 估计（1,000 次）。分数无变化时 κ 可能无定义。区间假设各行相互独立。','Intervals use 1,000 paired row bootstrap resamples assuming independent rows. κ may be undefined for constant ratings.')+'</p>';
  }
  return pane(t('人工金标准校准','Human gold-set calibration'),'audit',intro+files+buttons+blind+'<p role="status">'+esc(ctx.calNotice||'')+'</p>'+output);
}
