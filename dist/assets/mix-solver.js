import {deliveryEvaluator,originalVersion} from './delivery-metrics.js';
import {forecastDelivery,receiptLines,forecastLine} from './purchase-audit.js';
import {portfolio} from './engine.js';
import {contentKey,norm,trainingCheck} from './record-rules.js';
import {language} from './locale.js';
import {esc,pane,table,td,intent} from './ui.js';
import {settlementQuote,settlementAmount,numericValue} from './procurement.js';
import {intentEmbedding} from './classification.js';

const t=(zh,en)=>language()==='en'?en:zh;
const money = n => n.toLocaleString(language(), {maximumFractionDigits:6});
const percent = n => (100*n).toFixed(1)+'%';

export function isRectified(dataset,versions={}) {
  const visited=new Set();
  for(let d=dataset;d?.parent && !visited.has(d.id);d=versions[d.parent]) {
    visited.add(d.id);
    if(['深度清洗','移除评测重合指令','导入交付文件'].includes(d.note) || d.lineage?.changes?.length) return true;
  }
  return false;
}

// Freeze inputs once per sandbox visit. For small cases enumerate each subset once;
// adjusting only the budget then scans cached scenarios without rescanning any rows.
function buildScenarios(datasets,results,task,prices,rectified,includeRectified,versions) {
  const assess=deliveryEvaluator(task),check=trainingCheck(task),rates=new Map();
  const goals=Object.keys(task.goals), category=new Map(goals.map((k,i)=>[k,i]));
  const caps=goals.map(k=>task.goals[k]), weights=goals.map(k=>task.weights[k]);
  const weightSum=weights.reduce((a,b)=>a+b,0);
  const contentIds=new Map();
  function encode(row) {
    const key=contentKey(row);
    if(!contentIds.has(key)) contentIds.set(key,contentIds.size);
    const {scene,reason}=check(row);
    return [contentIds.get(key),reason?-1:(category.get(scene)??-1),!reason];
  }
  const history=(task.procurement?.history?.rows || []).map(encode);
  const byId=new Map(results.map(r=>[r.id,r])),candidates=[],excluded=[],excludedRevisions=[];
  for(const d of datasets) {
    const result=byId.get(d.id), quote=prices.get(d.id);
    const standalone=settlementAmount(quote,result?.valid.length??0);
    if(result?.status!=='pass'||d.scope!=='full'||standalone==null) {excluded.push(d.id);continue;}
    if(!includeRectified&&rectified.has(d.id)) {excludedRevisions.push(d.id);continue;}
    rates.set(d.id,assess(originalVersion(versions[d.id]??d,versions)).rate??0);
    candidates.push({id:d.id,quote,records:result.valid.map(i=>encode(d.rows[i])),standalone});
  }
  const seen=new Uint8Array(contentIds.size), counts=goals.map(()=>0);
  function add(records) {
    const changes=[];
    for(const item of records) {
      const [key,intent]=item;
      if(!seen[key]) {seen[key]=1; if(intent>=0) counts[intent]++; changes.push(item);}
    }
    return changes;
  }
  function undo(changes) {
    for(const [key,intent] of changes) {seen[key]=0;if(intent>=0) counts[intent]--;}
  }
  function measure() {
    const shares=counts.map((n,i)=>Math.min(1,n/caps[i]));
    const score=shares.reduce((s,x,i)=>s+x*weights[i],0)/weightSum;
    const completion=shares.reduce((s,x)=>s+x,0)/shares.length;
    return {score,completion,gaps:Object.fromEntries(goals.map((k,i)=>[k,Math.max(0,caps[i]-counts[i])]))};
  }
  const historyCount=add(history).length;
  const initial=measure(),empty={ids:[],steps:[],cost:0,netNew:0,trainable:0,usableUnit:null,quality:null,...initial};
  function append(candidate,cost,changes) {
    const amount=settlementAmount(candidate.quote,changes.length);
    const trainable=changes.reduce((n,item)=>n+Number(item[2]),0);
    return {id:candidate.id,added:changes.length,trainable,cost:amount,total:cost+amount};
  }
  function choice(steps) {
    const netNew=steps.reduce((sum,s)=>sum+s.added,0);
    const quality=netNew?steps.reduce((sum,s)=>sum+s.added*rates.get(s.id),0)/netNew:null;
    const trainable=steps.reduce((n,s)=>n+s.trainable,0),cost=steps.at(-1)?.total??0;
    return {ids:steps.map(s=>s.id),steps:[...steps],netNew,quality,cost,trainable,
      usableUnit:trainable?cost/trainable:null,...measure()};
  }
  const exact=candidates.length<=8, scenarios=[empty];
  if(exact) {
    function visit(start,steps,cost) {
      for(let i=start;i<candidates.length;i++) {
        const candidate=candidates[i],changes=add(candidate.records);
        const step=append(candidate,cost,changes);
        steps.push(step); scenarios.push(choice(steps)); visit(i+1,steps,step.total);
        steps.pop(); undo(changes);
      }
    }
    visit(0,[],0);
  }
  function simulate(selected) {
    const steps=[],changes=[];
    for(const candidate of candidates) {
      if(!selected.has(candidate.id)) continue;
      const change=add(candidate.records);
      changes.push(change); steps.push(append(candidate,steps.at(-1)?.total??0,change));
    }
    const result=choice(steps);
    for(const change of changes) undo(change);
    return result;
  }
  const maxBudget=candidates.reduce((n,c)=>n+c.standalone,0);
  return {initial,empty,candidates,excluded,excludedRevisions,historyCount,exact,scenarios,simulate,maxBudget};
}

function pickScenario(plan,mode,budget) {
  if (!['budget','quality','full'].includes(mode) || (mode!=='full' && (!Number.isFinite(budget)||budget<0))) throw Error('Invalid procurement objective or budget');
  const epsilon=1e-12;
  const affordable=choice=>mode==='full'||choice.cost<=budget+epsilon*Math.max(1,budget);
  const quality=choice=>mode==='full'?choice.completion:choice.score;
  const prefer=(choice,other)=>{
    if(mode==='quality'){
      if(!choice.netNew || choice.score<=plan.initial.score+epsilon)return false;
      if(!other.netNew || choice.quality>other.quality+epsilon)return true;
      if(choice.quality<other.quality-epsilon)return false;
    }
    const gain=quality(choice)-quality(other);
    return gain>epsilon || (Math.abs(gain)<=epsilon && (choice.cost<other.cost-epsilon ||
      (Math.abs(choice.cost-other.cost)<=epsilon && choice.ids.length<other.ids.length)));
  };
  let best=plan.empty;
  if(plan.exact) {
    for(const choice of plan.scenarios) {
      if(!affordable(choice)) continue;
      if(prefer(choice,best)) best=choice;
    }
  } else {
    const picked=new Set();
    while(picked.size<plan.candidates.length) {
      let winner=null,topRatio=-1,topGain=0;
      for(const c of plan.candidates) {
        if(picked.has(c.id)) continue;
        picked.add(c.id);const choice=plan.simulate(picked);picked.delete(c.id);
        if(!affordable(choice)) continue;
        if(mode==='quality'){
          if(prefer(choice,winner||best))winner=choice;
          continue;
        }
        const gain=quality(choice)-quality(best),deltaCost=choice.cost-best.cost;
        if(gain<=epsilon) continue;
        const efficiency=deltaCost<=0?Infinity:gain/deltaCost;
        if(efficiency>topRatio || (efficiency===topRatio && gain>topGain)) {
          winner=choice;topRatio=efficiency;topGain=gain;
        }
      }
      if(!winner) break;
      best=winner;for(const id of best.ids) picked.add(id);
    }
  }
  // Only promise a next threshold when all feasible subsets were evaluated.
  let next=null;
  if(plan.exact && mode==='budget') {
    for(const choice of plan.scenarios) {
      if(affordable(choice) || choice.score<=best.score+epsilon) continue;
      if(!next || choice.cost<next.cost || (choice.cost===next.cost && choice.score>next.score)) next=choice;
    }
  }
  return {...best,next,initial:plan.initial,excluded:plan.excluded,excludedRevisions:plan.excludedRevisions,
    historyCount:plan.historyCount,exact:plan.exact,full:Object.values(best.gaps).every(n=>n===0)};
}

export function solvePurchase(datasets,results,task,prices,{mode='budget',budget=0,includeRectified=true,versions={}}={}) {
  const revisions=new Set(datasets.filter(d=>isRectified(d,versions)).map(d=>d.id));
  return pickScenario(buildScenarios(datasets,results,task,prices,revisions,includeRectified,versions),mode,budget);
}
const cosine=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
function sample(items,max) {
  return items.length<=max?items:Array.from({length:max},(_,i)=>items[Math.floor(i*items.length/max)]);
}

export function expansion(prompts, reference, embed, threshold=.82) {
  const unique=values=>[...new Set(values.map(norm).filter(Boolean))];
  const pool=unique(prompts), base=unique(reference);
  const unit=text=>{const v=embed(text);return v && v.length && v.some(n=>n!==0)?v:null;};
  const baseline=sample(base,512).map(unit).filter(Boolean);
  let scored=0,novel=0;
  const inspected=sample(pool,256);
  if(baseline.length) for(const text of inspected) {
    const v=unit(text);
    if(!v) continue;
    scored++;
    if(!baseline.some(b=>cosine(v,b)>=threshold)) novel++;
  }
  return {novel,scored,total:pool.length,inspected:inspected.length,baseline:baseline.length};
}

let currentRun=null, last=null, budgetValue='', modeValue='budget', includeRectified=true;
let simulateCleaning=false;
let sandbox=null, quoteKey='', cachedPlans=new Map();
let space=null, pending=null, modelFailed=false;
const cachedVectors=new Map();
function embed(text) {
  if(!cachedVectors.has(text)) {
    if(cachedVectors.size>4096) cachedVectors.clear();
    cachedVectors.set(text,intentEmbedding(text,space));
  }
  return cachedVectors.get(text);
}
function loadSpace() {
  if(space||pending||modelFailed) return;
  pending=fetch('./data/intent-vectors.json').then(async res=>{
    if(!res.ok) throw Error();space=await res.json();
  }).catch(()=>{modelFailed=true;}).finally(()=>{
    pending=null;
    if(document.getElementById('mix-expansion')) document.dispatchEvent(new Event('mix-vectors-ready'));
  });
}
export function semanticTable(ds,rs,task,selected) {
  if(!space) return modelFailed?t('场景向量未载入。','Scene vectors are unavailable.'):t('正在载入场景向量…','Loading scene vectors…');
  const source=new Map(ds.map(d=>[d.id,d])), result=new Map(rs.map(r=>[r.id,r]));
  const history=(task.procurement?.history?.rows||[]).map(r=>r.instruction);
  const rows=[],prior=[...history];
  for(const id of [...new Set([...selected,...ds.map(d=>d.id)])]) {
    const d=source.get(id),r=result.get(id);if(!d||!r) continue;
    const prompts=r.valid.map(i=>d.rows[i].instruction);
    const x=expansion(prompts,prior,embed);
    rows.push(td(esc(d.name),selected.includes(id)?t('已选','Selected'):t('候选','Candidate'),
      x.scored?percent(x.novel/x.scored)+' ('+x.novel+'/'+x.scored+')':'—',x.inspected+' / '+x.total,String(x.baseline)));
    if(selected.includes(id)&&r.status==='pass') for(const prompt of prompts) prior.push(prompt);
  }
  return table([t('批次','Batch'),t('组合状态','Mix status'),t('问法扩展度','Coverage expansion'),t('抽查 / 唯一指令','Sample / unique prompts'),t('参照向量数','Reference vectors')],rows);
}
function currentPlan() {
  const cacheKey=JSON.stringify([includeRectified,simulateCleaning]);
  if(!cachedPlans.has(cacheKey)) {
    const {ds,rs,run,quotes,revisions}=sandbox;
    const previews=ds.map((d,i)=>simulateCleaning ? forecastDelivery(d,rs[i],run.task) : {dataset:d,result:rs[i]});
    const simulated=previews.filter(({dataset,result},i)=>dataset!==ds[i]&&result.status==='pass').map(x=>x.dataset.id);
    const plan=buildScenarios(previews.map(x=>x.dataset),previews.map(x=>x.result),run.task,quotes,
      new Set([...revisions,...simulated]),includeRectified,sandbox.versions);
    plan.simulated=simulated;
    cachedPlans.set(cacheKey,plan);
  }
  return cachedPlans.get(cacheKey);
}

function coverageChart(targets,before,after) {
  const all=Object.keys(targets);
  const fraction=(key,gaps)=>1-gaps[key]/targets[key];
  const legend=all.map(k=>td(esc(intent(k)),percent(fraction(k,before)),percent(fraction(k,after)))).join('');
  const values=table([t('场景','Scenario'),t('已有覆盖','Owned'),t('采购后','After purchase')],[legend]);
  if(all.length<3) return values;
  const axes=all.slice(0,8), center=97, radius=66;
  function point(i,r) {
    const angle=2*Math.PI*i/axes.length-Math.PI/2;
    return [center+r*Math.cos(angle),center+r*Math.sin(angle)];
  }
  const coords=(keyList,gaps)=>keyList.map((k,i)=>point(i,radius*(gaps?fraction(k,gaps):1)).join(',')).join(' ');
  const grid=[.5,1].map(r=>'<polygon class="sandbox-grid" points="'+axes.map((_,i)=>point(i,radius*r).join(',')).join(' ')+'"/>').join('');
  const labels=axes.map((k,i)=>{
    const [x,y]=point(i,radius),[lx,ly]=point(i,radius+13);
    return '<line class="sandbox-grid" x1="'+center+'" y1="'+center+'" x2="'+x+'" y2="'+y+'"/><text x="'+lx+'" y="'+ly+'" text-anchor="middle" dominant-baseline="central">'+(i+1)+'</text>';
  }).join('');
  return '<div class="sandbox-chart"><svg viewBox="0 0 194 194" aria-hidden="true">'+grid+labels+
    '<polygon class="sandbox-after" points="'+coords(axes,after)+'"/><polygon class="sandbox-before" points="'+coords(axes,before)+'"/></svg>'+
    '<div><strong>'+t('场景覆盖率','Scenario coverage')+'</strong><p>'+axes.map((k,i)=>(i+1)+' '+esc(intent(k))).join(' · ')+'</p><p>'+
    t('虚线为已有覆盖，实线为采购后覆盖。','Dashed: owned. Solid: after purchase.')+'</p></div></div>'+
    '<details><summary>'+t('查看各场景覆盖率','View coverage by scenario')+'</summary>'+values+'</details>';
}
function strategyCards(){
  const plan=currentPlan(),budget=numericValue(budgetValue);
  if(budget==null)return '';
  const keys=new Map(sandbox.ds.map(d=>[d.id,d.key]));
  const currency=esc(sandbox.run.task.procurement?.currency||'');
  const choices=[
    ['budget',t('覆盖优先','Coverage first')],
    ['quality',t('质量优先','Quality first')],
    ['full',t('成本优先 · 补齐目标','Least cost to fill targets')]
  ];
  return '<div class="strategy-grid">'+choices.map(([mode,label])=>{
    const s=mode===modeValue?last:pickScenario(plan,mode,budget);
    const forecast=s.ids.some(id=>plan.simulated.includes(id));
    const difference=mode==='full' && s.cost>budget+1e-9;
    const issues=Object.entries(s.gaps).filter(([,v])=>v).map(([k,v])=>intent(k)+' '+v);
    const status=[forecast?t('待复检','Forecast'):null,
      difference?t('超预算 ','Over by ')+money(s.cost-budget):null,
      mode==='full'&&!s.full?t('无法补齐','Infeasible'):null].filter(Boolean).join(' · ');
    return '<button type="button" class="strategy-card" data-act="choose-strategy" data-mode="'+mode+'" aria-pressed="'+(mode===modeValue)+'">'+
      '<strong>'+label+'<span>'+esc(s.ids.map(id=>keys.get(id)).join(' + ')||'—')+'</span></strong>'+
      '<b>'+money(s.cost)+' '+currency+'</b><small>'+t('净新增 ','Net new ')+s.netNew+' · '+t('初交质量 ','Quality ')+(s.quality==null?'—':percent(s.quality))+'</small>'+
      '<small>'+t('可训练新增 ','Trainable gain ')+s.trainable+' · '+t('单价 ','Unit cost ')+(s.usableUnit==null?'—':money(s.usableUnit)+' '+currency)+'</small>'+
      '<span class="strategy-track"><i style="width:'+percent(s.score)+'"></i></span>'+
      '<small>'+t('加权覆盖 ','Coverage ')+percent(s.score)+'</small>'+
      '<small>'+esc(issues.length?t('仍缺 ','Gaps ')+issues.join(' · '):t('全部达标','All targets met'))+'</small>'+
      (status?'<small class="strategy-warning">'+esc(status)+'</small>':'')+'</button>';
  }).join('')+'</div>';
}

function sandboxResult() {
  const plan=currentPlan(),budget=numericValue(budgetValue);
  if(modeValue!=='full' && budget==null) {
    last=null;
    return '<p class="sub">'+t('请输入非负预算。','Enter a nonnegative budget.')+'</p>';
  }
  last=pickScenario(plan,modeValue,budget);
  const {ds,run,archived}=sandbox;
  const byId=new Map(ds.map(d=>[d.id,d]));
  const names=ids=>ids.map(id=>byId.get(id)?.name||id).join(' + ');
  const gaps=Object.entries(last.gaps).filter(([,v])=>v>0).map(([k,v])=>intent(k)+' '+v).join(' · ');
  const currency=run.task.procurement?.currency||'';
  const spend=cost=>esc(money(cost)+' '+currency);
  const limitWarning=modeValue==='full'&&budget!=null&&last.cost>budget+1e-9?
    '<p class="callout">'+t('补齐方案超出当前预算 ','Plan exceeds the current budget by ')+spend(last.cost-budget)+'</p>':'';
  const summary=limitWarning+'<div class="sandbox-metrics"><div><small>'+t('预计支出','Estimated spend')+'</small><b>'+spend(last.cost)+'</b></div><div><small>'+
    t('可训练数据加权覆盖','Weighted trainable coverage')+'</small><b>'+percent(last.score)+'</b><small>'+t('已有','Owned')+' '+percent(last.initial.score)+'</small></div></div>'+
    '<p><strong>'+esc(names(last.ids)||t('无需新增采购','No purchase selected'))+'</strong></p><p>'+esc(gaps?t('剩余缺口','Remaining gaps')+' · '+gaps:t('全部目标已覆盖','All targets covered'))+'</p>';
  const steps=last.steps.length?table([t('批次','Batch'),t('计费净新增','Net new'),t('可训练新增','Trainable gain'),t('本批结算额','Batch cost'),t('每条可训练新增成本','Cost per trainable gain')],
    last.steps.map(s=>td(esc(names([s.id])),String(s.added),String(s.trainable),spend(s.cost),s.trainable?spend(s.cost/s.trainable):'—'))):'';
  const exclusion=[last.excluded.length?t('未通过验收、交付不完整或缺少报价','Ineligible, incomplete or unpriced')+' · '+names(last.excluded):'',
    last.excludedRevisions.length?t('已排除整改批次','Rectified batches excluded')+' · '+names(last.excludedRevisions):''].filter(Boolean);
  const pending=last.ids.filter(id=>plan.simulated.includes(id));
  const forecastNote=pending.length?'<p class="callout">'+t('预清洗预测，须正式整改复检后才能应用','Forecast only. Recheck deliveries before applying')+' · '+esc(names(pending))+'</p>':'';
  const next=last.next;
  const nextStep=next?'<div class="budget-next"><span>'+
    t('预算再加 ','Raise the limit by ')+spend(next.cost-budget)+t(' 可将覆盖率提高到 ',' to reach ')+percent(next.score)+
    '</span><small>'+esc(names(next.ids))+'</small><button type="button" data-act="next-budget" data-budget="'+next.cost+'">'+
    t('试算 ','Preview ')+spend(next.cost)+'</button></div>':'';
  return forecastNote+summary+nextStep+coverageChart(run.task.goals,last.initial.gaps,last.gaps)+steps+
    '<p class="note">'+esc(last.exact?t('已穷举全部可选批次组合。','All eligible batch subsets evaluated.'):
      t('批次超过 8 个，使用贪心近似。','Greedy approximation for more than eight batches.'))+'</p>'+
    exclusion.map(s=>'<p class="note">'+esc(s)+'</p>').join('')+
    (pending.length?'':sandbox.guide?'<button type="button" class="primary" data-act="tour-export">'+t('使用此方案，预览 ChatML 导出','Use this plan and preview ChatML export')+'</button>':!archived?'<button type="button" data-act="use-solver">'+t('使用这组批次','Use this mix')+'</button>':'');
}
export function solverPane(ds,rs,run,mix,versions,archived,guide=false) {
  const quotes=new Map(ds.map(d=>[d.id,settlementQuote(d,run.task,versions)]));
  const key=JSON.stringify([...quotes]);
  if(currentRun!==run || quoteKey!==key) {
    cachedPlans.clear();quoteKey=key;
    if(currentRun!==run) {
      modeValue='budget';includeRectified=true;simulateCleaning=false;budgetValue='';
    }
    currentRun=run;
  }
  const revisions=new Set(ds.filter(d=>isRectified(d,versions)).map(d=>d.id));
  sandbox={ds,rs,run,archived,quotes,revisions,guide,versions};
  const plan=currentPlan();
  if(budgetValue==='') budgetValue=String(Math.max(0,...plan.candidates.map(c=>c.standalone)));
  if(typeof document!=='undefined') loadSpace();
  const moneyLabel=run.task.procurement?.currency?' ('+esc(run.task.procurement.currency)+')':'';
  const controls='<div class="sandbox-controls"><label class="field">'+t('采购目标','Purchase objective')+
    '<select id="solver-mode"><option value="budget" '+(modeValue==='budget'?'selected':'')+'>'+t('预算内尽量覆盖更多场景','Maximize weighted coverage within budget')+'</option><option value="quality" '+(modeValue==='quality'?'selected':'')+'>'+t('预算内优先选择初交质量高的批次','Prioritize first-delivery quality within budget')+'</option><option value="full" '+(modeValue==='full'?'selected':'')+'>'+t('以最低成本补齐全部目标','Minimize spend to fulfill all targets')+'</option></select></label>'+
    '<label class="field">'+t('预算上限','Budget limit')+moneyLabel+'<input id="solver-budget" type="number" min="0" step="any" value="'+esc(budgetValue)+'"></label>'+
    '<input id="solver-slider" type="range" aria-label="'+t('调整预算上限','Adjust budget limit')+'" min="0" max="'+Math.max(1,Math.ceil(plan.maxBudget),Number(budgetValue)||0)+'" step="any" value="'+esc(budgetValue)+'">'+
    '<label class="checks"><input type="checkbox" id="solver-rectified" '+(includeRectified?'checked':'')+'>'+t('允许纳入整改后通过验收的批次','Include rectified batches that passed review')+'</label>'+
    '<label class="checks"><input type="checkbox" id="solver-preclean" '+(simulateCleaning?'checked':'')+'>'+t('按系统预清洗结果测算','Simulate pre-cleaning')+'</label>'+
    '<p class="note">'+t('按合同对去重后的净新增结算。覆盖和可训练单价按默认导出过滤后、采样前估计。调整导出过滤或权重后，请核对实际交付量。','Net-new records determine charges. Coverage and unit cost use default export filters before sampling. Check final delivery counts after changing filters or weights.')+'</p></div>';
  return pane(t('采购组合推演','Purchase simulator'),'compare','<div class="sandbox-layout">'+controls+
    '<div id="solver-result" class="sandbox-result" aria-live="polite">'+sandboxResult()+'</div></div><p class="note">'+t(
      '每种组合先扣除库存和批次间的重复样本，再按净新增条数重算阶梯价。可选批次不超过 8 个时缓存全部组合供滑块筛选。更多批次用贪心近似，质量优先逐轮比较初交质量，另两种策略按单位新增成本带来的覆盖提升选择。',
      'Each mix is deduplicated and repriced at its net-new tier rates. Up to 8 eligible batches use cached exhaustive search. Larger cases use a greedy estimate based on initial quality or marginal coverage per additional cost.')+'</p>')+
    pane(t('采购策略对比','Compare strategies'),'chart','<div id="strategies">'+strategyCards()+'</div>'+
      '<p class="note">'+t('点击卡片切换试算，应用后才会改变采购组合。成本优先单独估算补齐全部目标的费用，可能超预算。质量优先在提高覆盖的方案中，按净新增量加权比较各批初交合格行占比，同分时优先覆盖更多场景。',
      'Select a card to preview it, then apply the mix separately. Filling all targets may cost more than the budget. Quality first maximizes the net-new weighted clean share of first deliveries among plans that improve coverage. Coverage breaks ties.')+'</p>'+
      '<details><summary>'+t('初交质量怎么算','How quality is measured')+'</summary><p>'+t('按当前标准回看每批初版。字段完整、语言符合、批内唯一，且无评测重合、敏感信息和待核实标签的行数除以交付行数。已有库存只影响结算与净新增。此指标不判断回答事实是否正确。','Use the first version under current rules. Count complete, language-matched, unique rows without benchmark hits, sensitive fields or pending labels, divided by delivered rows. Inventory affects billing and novelty. This measure does not assess factual accuracy.')+'</p></details>')+
    pane(t('问法覆盖扩展度','Semantic coverage expansion'),'chart','<div id="mix-expansion">'+semanticTable(ds,rs,run.task,mix)+'</div><p class="note">'+
    t('将独立指令与历史库和先前所选批次做向量比较。最高余弦相似度低于 0.82 计为新问法。使用客服语料 LSA，按行序等距抽查最多 256 条指令、512 条参照。零向量和空参照不计入分母。',
      'Compare unique prompts against owned history and earlier selections. Maximum cosine below 0.82 counts as expansion. Support-corpus LSA uses systematic samples of up to 256 prompts and 512 references. Empty references and zero vectors are excluded.')+'</p>');
}

// Update the output region only. Replacing the range during a drag drops pointer capture.
export function updateSandbox(input) {
  const parent=input.closest('.sandbox-layout');
  if(!parent || !sandbox)return;
  const slider=parent.querySelector('#solver-slider'),number=parent.querySelector('#solver-budget');
  if(input.id==='solver-mode') modeValue=input.value;
  else if(input.id==='solver-preclean') simulateCleaning=input.checked;
  else if(input.id==='solver-rectified') includeRectified=input.checked;
  else if(input.id==='solver-slider') {
    budgetValue=String(Math.round(Number(input.value)*100)/100);number.value=budgetValue;
  } else if(input.id==='solver-budget') budgetValue=input.value;
  else return;
  const plan=currentPlan();
  slider.max=String(Math.max(1,Math.ceil(plan.maxBudget),Number(budgetValue)||0));
  slider.value=budgetValue||'0';
  parent.querySelector('#solver-result').innerHTML=sandboxResult();
  document.getElementById('strategies').innerHTML=strategyCards();
}
export const proposedMix=()=>last?.ids?.slice()??null;

export function decisionSummary(run,datasets,results,receipt) {
  const selected=receipt.batches.map(b=>b.id);
  const {training}=portfolio(selected,datasets,results,run.task);
  const returned=results.filter(r=>r.status==='block').map(r=>datasets.find(d=>d.id===r.id).name);
  return [
    ...receiptLines(receipt),forecastLine(training,receipt),
    t('可训练数据剩余缺口率','Remaining trainable gaps')+' · '+Object.entries(training.gaps).map(([k,n])=>intent(k)+' '+percent(n/run.task.goals[k])).join(' · '),
    t('需附整改退回清单','Attach remediation notices for')+' · '+(returned.join(' · ')||t('无','None'))
  ];
}
