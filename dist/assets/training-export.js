import {contentKey,norm} from './engine.js';
import {benchmarkMatcher} from './deep-scan.js';
import {classifyComplexity} from './complexity.js';
import {language} from './locale.js';
import {piiCategories} from './pii.js';
import {mixLineage, syntheticFlag, synthThreshold} from './provenance.js';
import {download,esc,intent,pane,table,td} from './ui.js';
import {zipTextFiles} from './training-zip.js';

const t = (zh,en) => language()==='en' ? en : zh;
const sceneOf = row => norm(row.intent) || 'other';
const byText = (a,b) => a<b ? -1 : a>b ? 1 : 0;
const formats = ['ChatML','ShareGPT','Alpaca'];

export function trainingPool(entries, task = {}, filterFlagged=true) {
  const excluded = {missing:0,review:0,benchmark:0,ngram:0,pii:0,language:0}, records = [], counts = new Map();
  const match=benchmarkMatcher(task.benchmarks), review=[];
  const restrictedPrompts = new Set();
  const lengths = {history:{sum:0,n:0},added:{sum:0,n:0}};
  for (const entry of entries) {
    const {row,from} = entry, scene = sceneOf(row);
    // Evaluate groups before downsampling. Dropping a synthetic sibling must never
    // make its real counterpart eligible for validation.
    const prompt=norm(row.instruction), sensitive=piiCategories(row).length>0;
    const hit=match(prompt);
    if (syntheticFlag(row)!==false || sensitive || scene==='__review__' || hit)
      restrictedPrompts.add(prompt);
    let reason;
    if (hit) {
      reason=hit.kind;
      review.push({dataset:from.dataset,version:from.version,line:from.line,kind:hit.kind,benchmark:hit.index+1});
    } else if (!norm(row.instruction) || !norm(row.response)) reason='missing';
    else if (filterFlagged && scene==='__review__') reason='review';
    else if (task.language && task.language!=='any' && norm(row.language)!==norm(task.language)) reason='language';
    else if (filterFlagged && sensitive) reason='pii';
    if (reason) { excluded[reason]++; continue; }
    records.push(entry);
    counts.set(scene,(counts.get(scene)||0)+1);
    const section = from.baseline ? lengths.history : lengths.added;
    section.sum += [...String(row.response)].length;
    section.n++;
  }
  return {records, counts, excluded, lengths, restrictedPrompts, review};
}

// FNV-1a orders records reproducibly. Full normalized strings, never hashes, define group identity.
function rank(value,seed) {
  let result = (2166136261^seed)>>>0;
  for (let i=0; i<value.length; i++) result=Math.imul(result^value.charCodeAt(i),16777619)>>>0;
  return result;
}

export function trainingSplit(pool, {weights={},validationPercent=10,seed=42}={}) {
  if (!Number.isSafeInteger(seed) || seed<0 || seed>4294967295 || !Number.isFinite(validationPercent) || validationPercent<0 || validationPercent>50)
    throw RangeError('Invalid split settings');
  const strata = new Map(), quotas = new Map(), totals = new Map();
  let scale = Infinity;
  for (const [scene,n] of pool.counts) {
    const weight = Object.hasOwn(weights,scene) ? weights[scene] : n;
    if (!Number.isFinite(weight) || weight<0) throw RangeError('Invalid scene weight');
    quotas.set(scene,weight);
    if (weight>0) scale=Math.min(scale,n/weight);
    strata.set(scene,[]);
  }
  for (const record of pool.records) {
    const key=contentKey(record.row);
    strata.get(sceneOf(record.row)).push({key,rank:rank(key,seed),record});
  }
  const groups=new Map();
  for (const [scene,rows] of strata) {
    const n=Number.isFinite(scale) ? Math.min(rows.length,Math.floor(scale*quotas.get(scene)+1e-8)) : 0;
    totals.set(scene,n);
    rows.sort((a,b)=>a.rank-b.rank || byText(a.key,b.key));
    for (const {record} of rows.slice(0,n)) {
      const key=norm(record.row.instruction);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(record);
    }
  }
  const ranked=[...groups.entries()].map(([key,records])=>({key,records,rank:rank(key,seed^0x9129)}))
    .sort((a,b)=>a.rank-b.rank || byText(a.key,b.key));
  const train=[],val=[];
  const total=[...totals.values()].reduce((a,b)=>a+b,0);
  const target=validationPercent>0 ? Math.max(1,Math.round(total*validationPercent/100)) : 0;
  const eligible=ranked.filter(g=>!pool.restrictedPrompts.has(g.key) && g.records.length<=total/2);
  const selected=new Set();
  if (validationPercent>0 && ranked.length>1 && eligible.length) {
    const first=eligible.reduce((best,g)=>Math.abs(g.records.length-target)<Math.abs(best.records.length-target) ? g : best);
    selected.add(first.key);
    let count=first.records.length;
    for (const g of eligible) {
      if (g===first || selected.size+1>=ranked.length) continue;
      const next=count+g.records.length;
      if (next<=total/2 && Math.abs(next-target)<Math.abs(count-target)) {selected.add(g.key);count=next;}
    }
  }
  for (const group of ranked) {
    const bucket=selected.has(group.key) ? val : train;
    for (const record of group.records) bucket.push(record);
  }
  return {train,val,totals,groups:groups.size,total,eligibleGroups:eligible.length,effectiveWeights:Object.fromEntries(quotas)};
}

export function formatTrainingRow(row, format) {
  const instruction=String(row.instruction), context=String(row.context??''), response=String(row.response);
  if (format==='Alpaca') return {instruction,input:context,output:response};
  const user=context.trim() ? instruction+'\n\n'+context : instruction;
  if (format==='ChatML') return {messages:[{role:'user',content:user},{role:'assistant',content:response}]};
  if (format==='ShareGPT') return {...(context.trim()?{instruction_chars:[...instruction].length}:{}),conversations:[{from:'human',value:user},{from:'gpt',value:response}]};
  throw RangeError('Unknown format');
}

function syntheticSummary(records) {
  let synthetic=0, unknown=0;
  for (const {row} of records) {
    const flag=syntheticFlag(row);
    if (flag===true) synthetic++;
    if (flag===null) unknown++;
  }
  const total=records.length;
  return {total,synthetic,known_non_synthetic:total-synthetic-unknown,unknown,
    share:total && !unknown ? synthetic/total : null,
    minimum_share:total?synthetic/total:null, maximum_share:total?(synthetic+unknown)/total:null};
}

export function trainingFiles(split, options, audit={},task={}) {
  const lines=rows=>rows.length ? rows.map(x=>JSON.stringify(x)).join('\n')+'\n' : '';
  const files={},lineage=[];
  for (const name of ['train','val']) {
    files[name+'.jsonl']=lines(split[name].map(({row,from},i)=>{
      lineage.push({split:name,line:i+1,source:from,scene:sceneOf(row),complexity:classifyComplexity(row),
        instruction_chars:[...String(row.instruction)].length,is_synthetic:syntheticFlag(row)});
      return formatTrainingRow(row,options.format);
    }));
  }
  files['lineage.jsonl']=lines(lineage);
  files['manifest.json']=JSON.stringify({schema:'datalens-training/1',...audit,...options,groupBy:'normalized instruction',
    sceneCounts:Object.fromEntries(split.totals),promptGroups:split.groups,train:split.train.length,val:split.val.length},null,2);
  files['dataset_manifest.json']=JSON.stringify({
    purchase:audit.purchase??null,
    delivery:deliverySummary(split,task),
    schema:'datalens-dataset/1',format:options.format,run:audit.run??null,selected_versions:audit.selection??[],
    baseline:task.procurement?.history ? {id:task.procurement.history.id,version:task.procurement.history.version??1}:null,
    split:{seed:options.seed??42,group_by:'normalized_instruction',validation_policy:'explicit_real_only',target_validation_percent:options.validationPercent??10,
      eligible_prompt_groups:split.eligibleGroups,train_rows:split.train.length,validation_rows:split.val.length},
    acceptance:{language:task.language??'any',min_usable_rows:task.minRows??null,max_benchmark_overlaps:task.maxOverlap??null,
      max_sensitive_rows:task.maxPiiRows??null,require_full_delivery:task.full??false,require_source_license:task.license??false,
      benchmark_count:task.benchmarks?.length??0,scene_targets:task.goals??{},scene_goal_weights:task.weights??{},
      minimum_complexity_by_scene:task.complexityMin??{}},
    export_filters:{require_instruction_and_response:true,filter_flagged_rows:options.filterFlagged??true,
      benchmark_policy:'exclude_exact_and_13gram',benchmark_review:audit.review??[],excluded_rows:audit.excluded??{}},
    sampling:{method:'without_replacement',weights:split.effectiveWeights,selected_counts:Object.fromEntries(split.totals),
      realized_shares:Object.fromEntries([...split.totals].map(([k,n])=>[k,split.total?n/split.total:null]))},
    synthetic:{warning_percent:synthThreshold(),all:syntheticSummary([...split.train,...split.val]),
      train:syntheticSummary(split.train),validation:syntheticSummary(split.val)},
    row_lineage_file:'lineage.jsonl'
  },null,2);
  return files;
}

export function deliverySummary(split,task) {
  const rows=[...split.train,...split.val];
  const owned=rows.filter(x=>x.from.baseline).length;
  const gaps=Object.fromEntries(Object.entries(task.goals||{}).map(([scene,goal])=>
    [scene,Math.max(0,goal-(split.totals.get(scene)||0))]));
  return {owned,net_new:rows.length-owned,remaining_gaps:gaps};
}

// Checksums detect accidental changes. They do not authenticate a supplier.
export async function withChecksums(files) {
  const hashes=[];
  const encoder=new TextEncoder();
  for (const [name,body] of Object.entries(files)) {
    const hash=await crypto.subtle.digest('SHA-256',encoder.encode(body));
    const digest=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
    hashes.push(digest+'  '+name);
  }
  return {...files,'checksums.sha256':hashes.join('\n')+'\n'};
}

function deliveryPreview(split,task,purchase,pool) {
  const delivery=deliverySummary(split,task);
  const metrics=[
    [t('去重后','Unique'),current.entries.length],
    [t('过滤后','Eligible'),pool.records.length],
    [t('最终导出','Exported'),split.total],
    [t('其中新增','New in export'),delivery.net_new]
  ];
  const gap=Object.entries(delivery.remaining_gaps).filter(([,n])=>n).map(([k,n])=>intent(k)+' '+n);
  const reasons={missing:t('字段缺失','Missing fields'),language:t('语言不符','Language'),
    review:t('场景待核实','Unverified scene'),benchmark:t('评测题完全重合','Exact benchmark'),ngram:t('连续 13 词重合','13-gram overlap'),pii:t('敏感信息','Sensitive data')};
  const excluded=Object.entries(pool.excluded).filter(([,n])=>n).map(([k,n])=>reasons[k]+' '+n);
  const review=pool.review.length?'<details data-benchmark-review><summary>'+
    t('评测重合待复核 · 已隔离 ','Benchmark review · quarantined ')+pool.review.length+'</summary><p class="sub">'+
    t('请在深度质检中按版本和行号核查。整改后重新验收并导出。完整索引随包保留。','Review the source version and row in Quality lab, then recheck the revised batch. The manifest lists every hit.')+'</p>'+
    table([t('版本 ID','Version ID'),t('行号','Row'),t('规则','Match'),t('评测序号','Reference')],
      pool.review.slice(0,20).map(q=>td(esc(q.dataset)+' · v'+Number(q.version),String(q.line),reasons[q.kind],String(q.benchmark))))+'</details>':'';
  const sampling=pool.records.length-split.total;
  if(sampling)excluded.push(t('配比采样剔除 ','Sampling removed ')+sampling);
  const lost=purchase ? purchase.net_new-delivery.net_new : 0;
  return '<div class="delivery-counts">'+metrics.map(([label,n])=>'<div><small>'+label+'</small><b>'+n+'</b></div>').join('')+'</div>'+
    (excluded.length?'<p class="sub">'+esc(excluded.join(' · '))+'</p>':'')+
    review+(lost>0?'<p class="note">'+t('有 ','Of the purchased rows, ')+lost+t(' 条净新增记录未进入导出包。结算仍按采购组合计算。',' net-new rows were omitted. Payment is unchanged.')+'</p>':'')+
    '<p data-export-gaps>'+esc(gap.length?t('导出后仍缺 ','Remaining after export · ')+gap.join(' · '):t('导出包已覆盖全部场景目标。','All scene targets are covered in this export.'))+'</p>'+
    (options.validationPercent>0 && !split.val.length?'<p class="note">'+t('验证集为空。没有符合条件且不超过总量一半的独立问题组。','Validation is empty. No eligible independent prompt group fits within half the export.')+'</p>':'');
}

let current, settingsKey, options;
const formatField=()=>'<label class="field">'+t('训练格式','Training format')+'<select data-training-format>'+
  formats.map(x=>'<option'+(options.format===x?' selected':'')+'>'+x+'</option>').join('')+'</select></label>';
function viewResult() {
  const {pool,run}=current;
  const split=trainingSplit(pool,options);
  current.split=split;
  const goals=run.task.goals||{}, goalTotal=Object.values(goals).reduce((sum,x)=>sum+x,0);
  const rows=[...pool.counts].map(([key,n])=>{
    const kept=split.totals.get(key), share=split.total ? kept/split.total : 0;
    const target=goalTotal ? (Object.hasOwn(goals,key)?goals[key]:0)/goalTotal : null;
    const high=kept>0 && (target!==null ? share-target>=.15 : share>.5);
    return td(esc(intent(key)),String(n),String(kept),(100*share).toFixed(1)+'%',
      target===null?'—':(target*100).toFixed(1)+'%',high?t('占比偏高','Overrepresented'):'—');
  });
  const {history,added}=pool.lengths;
  const mean=x=>x.n ? x.sum/x.n : null;
  const h=mean(history),a=mean(added);
  const drift=h>0 && a!==null && a/h>=1.5;
  const weightTotal=Object.values(split.effectiveWeights).reduce((a,b)=>a+b,0);
  const pressure=[...pool.counts].map(([scene,n])=>[scene,weightTotal?pool.records.length*split.effectiveWeights[scene]/weightTotal/n:0]).filter(([,ratio])=>ratio>1.00001);
  return deliveryPreview(split,run.task,current.purchase,pool)+table([t('场景','Scene'),t('可采样','Eligible'),t('导出条数','Sampled'),t('导出占比','Export share'),t('需求占比','Goal share'),t('分布提示','Distribution')],rows)+
    '<p class="sub">'+t('按历史库与所选批次去重。导出占比高于需求占比至少 15 个百分点时提示复核。','Counts include deduplicated history and selected batches. A warning appears at 15 percentage points above the goal share.')+'</p>'+
    '<p>'+t('回复平均长度（字符）','Mean reply length (characters)')+' · '+t('历史库','History')+' '+(h===null?'—':h.toFixed(1))+' (n='+history.n+') · '+t('新增','New')+' '+(a===null?'—':a.toFixed(1))+' (n='+added.n+')'+
    (drift?' · <strong>'+t('新增回复均长达到历史库的 ','New replies average ')+(a/h).toFixed(1)+t(' 倍，请复核训练风格。','× the baseline; review the style shift.')+'</strong>':'')+'</p>'+
    '<p>'+t('验证集仅包含明确标注为真实的样本。含合成或来源未知样本的问题组只能进入训练集。','Validation uses explicitly real rows only. Prompt groups with synthetic or unknown rows stay in training.')+'</p>'+
    pressure.map(([scene,ratio])=>'<p class="note">'+esc(intent(scene))+' · '+t('若保持原总量，目标配比需平均使用每条样本 ','Maintaining the original size would require average reuse of ')+ratio.toFixed(2)+'×。'+t('当前按无放回采样缩减总量，每条最多使用一次。',' Actual sampling shrinks the export and uses each row at most once.')+'</p>').join('')+
    '<p>'+t('训练集','Train')+' '+split.train.length+' · '+t('验证集','Validation')+' '+split.val.length+' · '+t('唯一问题','Distinct prompts')+' '+split.groups+'</p>'+
    '<p class="sub">'+t('验证集会避开评测命中、敏感记录及待核实问题组。问题组整体切分，实际占比可能略有偏差。','Validation excludes benchmark, sensitive and unverified groups. Whole prompts may shift the actual split.')+'</p>'+
    '<p class="sub">'+t('下载后可在项目根目录校验','Verify the download from the project directory')+' · <code>python -m datalens verify DataLens-'+run.n+'-'+options.format+'.zip</code></p>'+
    '<p data-export-error role="alert"></p>'+
    '<button type="button" class="primary" data-download-training '+(!split.total?'disabled':'')+'>'+t('下载训练数据包','Download training ZIP')+'</button>';
}

export function trainingPanel(ds,rs,mix,run,purchase=null) {
  const key=JSON.stringify([run.n,run.at]);
  if (key!==settingsKey) {settingsKey=key;options={format:'ChatML',validationPercent:10,seed:42,filterFlagged:true,weights:Object.create(null)};}
  const entries=mixLineage(ds,rs,mix,run.task).records;
  return renderPanel(entries,run,mix,purchase);
}

function renderPanel(entries,run,mix,purchase) {
  const pool=trainingPool(entries,run.task,options.filterFlagged);
  current={pool,run,entries,selection:[...mix],purchase};
  const controls=[...pool.counts].map(([scene,n])=>'<label class="field">'+esc(intent(scene))+
    '<input data-training-weight="'+esc(scene)+'" aria-label="'+esc(intent(scene)+' '+t('采样权重','sampling weight'))+'" type="number" min="0" max="1000000" step="any" value="'+esc(Object.hasOwn(options.weights,scene)?options.weights[scene]:n)+'"></label>').join('');
  return pane(t('训练配比与导出','Training mix and export'),'download','<div data-training-panel class="form">'+
    '<div class="twocol">'+formatField()+'<label class="field">'+t('验证集目标占比（%）','Target validation share (%)')+
    '<input type="number" min="0" max="50" step="1" data-training-validation value="'+options.validationPercent+'"></label></div>'+
    '<label class="checks"><input type="checkbox" data-training-filter '+(options.filterFlagged?'checked':'')+'>'+t('同时跳过场景待核实或含敏感信息的记录','Also exclude unverified scenes and sensitive rows')+'</label>'+
    '<p class="sub">'+t('评测题完全匹配或连续 13 词重合的指令始终隔离，不进入训练集和验证集。','Exact and 13-gram benchmark matches are always excluded from both splits.')+'</p>'+
    '<label class="field">'+t('切分与采样种子','Split and sampling seed')+
    '<input type="number" data-training-seed min="0" max="4294967295" step="1" value="'+options.seed+'"></label>'+
    '<h3>'+t('场景采样权重','Scene sampling weights')+'</h3><p class="sub">'+t('默认保留全部样本。权重 2:1 表示希望两种场景按 2:1 分布。系统按现有数量向下取整，不重复抽取；填 0 可排除该场景。同一问题的不同回复始终划入同一集合。','Default weights retain all rows. A 2:1 ratio requests twice as many samples from one scene. Available counts cap the sample, rounded down without replacement. Zero omits a scene. Replies to the same normalized question always stay together.')+
    '</p><div class="twocol">'+controls+'</div><div data-training-results aria-live="polite">'+viewResult()+'</div></div>');
}

if (typeof document!=='undefined') {
  document.addEventListener('input',event=>{
    const el=event.target, host=el.closest('[data-training-panel]');
    if (!host || !current) return;
    if (el.hasAttribute('data-training-filter')) {
      options.filterFlagged=el.checked;
      const {entries,run,selection}=current;
      host.closest('section').outerHTML=renderPanel(entries,run,selection,current.purchase);
      document.querySelector('[data-training-filter]')?.focus();
      return;
    }
    const results=host.querySelector('[data-training-results]');
    for (const input of host.querySelectorAll('input[type=number]')) {
      if (input.value==='' || !input.validity.valid) {results.textContent=t('请检查权重、切分种子与验证集比例。','Check the weights, seed and validation percentage.');return;}
    }
    for (const input of host.querySelectorAll('[data-training-weight]')) {
      const key=input.dataset.trainingWeight,value=Number(input.value);
      if (value===current.pool.counts.get(key)) delete options.weights[key];
      else options.weights[key]=value;
    }
    options.seed=Number(host.querySelector('[data-training-seed]').value);
    options.validationPercent=Number(host.querySelector('[data-training-validation]').value);
    options.format=host.querySelector('[data-training-format]').value;
    results.innerHTML=viewResult();
  });
  document.addEventListener('click',async event=>{
    if (!event.target.closest('[data-download-training]') || !current?.split?.total) return;
    const button=event.target.closest('[data-download-training]');
    const alert=button.closest('[data-training-panel]').querySelector('[data-export-error]');
    button.disabled=true;
    alert.textContent='';
    try {
      const {run,pool,selection,split,purchase}=current;
      const settings={...options,weights:split.effectiveWeights};
      const files=trainingFiles(split,settings,{run:run.n,selection,purchase,review:pool.review,excluded:pool.excluded,replyLengths:pool.lengths},run.task);
      const payload=globalThis.crypto?.subtle ? await withChecksums(files) : files;
      download('DataLens-'+run.n+'-'+settings.format+'.zip',zipTextFiles(payload),'application/zip');
      if(!payload['checksums.sha256'])alert.textContent=t('当前环境无法生成校验值，请使用 HTTPS 或 localhost。','No checksum support here. Use HTTPS or localhost.');
    }catch{
      alert.textContent=t('打包失败，请缩小导出规模或检查浏览器存储。','Export failed. Reduce the sample or check browser storage.');
    }finally{button.disabled=false;}
  });
}
