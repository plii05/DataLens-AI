import {language} from './locale.js';
import {tiers,tierNames} from './complexity.js';
import {analyze} from './engine.js';
import {download,esc,intent,pane,table,td} from './ui.js';
import {filterColumns,matchesFilter} from './quality-filter.js';
import {maskText} from './deep-scan.js';

const t = (zh,en) => language() === 'en' ? en : zh;
const labels = {
  missing:['字段缺失','Missing fields'], exact:['精确重复','Exact duplicate'], fuzzy:['近似重复','Near duplicate'],
  benchmark:['评测题完全重合','Exact benchmark match'], ngram:['连续 13 词重合','13-gram overlap'],
  pii:['隐私信息或密钥','PII or key'], toxicity:['疑似有害措辞','Toxicity indicator'], bias:['疑似偏见','Bias indicator'],
  garbled:['乱码标记','Encoding artifact'], long:['超过长度阈值','Over length limit']
};
const label = kind => labels[kind] ? t(...labels[kind]) : kind;
const pageSize = 12;
const demoId = '@quality-demo';
let datasets = [], run, archived, selection = demoId, source, benchmarks = [];
let demo, demoTask, demoPromise, demoRevision = 0, generation = 0;
let worker, scan, preview, scanError = '', cleaning = false, limit = 4096, cacheKey;
let difficulty = '', counts = {};
let kind = '', query = '', page = 0, serial = 0, filteredLines = null, filterEngine = '', filterPending = false;
let settings = {maskPII:true,removeExact:true,removeGarbled:true,removeLong:false};
const root = () => document.getElementById('quality-lab');
const safe = value => esc(maskText(value));
const button = (key,title,primary=false,disabled=false) =>
  '<button type="button" data-ql="'+key+'" class="'+(primary?'primary':'')+'" '+(disabled?'disabled':'')+'>'+esc(title)+'</button>';
const term = (name,value) => '<dt>'+esc(name)+'</dt><dd>'+value+'</dd>';
const pct = value => (value*100).toFixed(1)+'%';

export function parseQualityQuery(text,intents=[]) {
  const q=text.trim().toLowerCase();
  const tags=[], spec={};
  const length=q.match(/(?:少于|低于|小于|短于|under|below|less than|shorter than|<)\s*(\d+)/i);
  if (length) {
    const n=Number(length[1]);
    tags.push(t('回答字符数 < ','Response characters < ')+n);
    spec.limit=Math.min(n,Number.MAX_SAFE_INTEGER);
  }
  if (/重复|duplicat/i.test(q)) {
    tags.push(t('精确或近似重复','Exact or near duplicate'));
    spec.duplicate=true;
  }
  if (/隐私|邮箱|手机号|\bpii\b|privacy/i.test(q)) {
    tags.push(label('pii'));spec.pii=true;
  }
  const aliases={finance:['金融','finance','financial'],refund:['退款','refund'],shipping:['物流','shipping'],billing:['账单','billing'],account:['账户','account']};
  const match=Object.entries(aliases).find(([,names])=>names.some(n=>q.includes(n)));
  const intent=match?.[0] || intents.find(x=>x&&q.includes(x.toLowerCase()));
  if (intent) {
    const names=new Set([intent,...(aliases[intent]||[])].map(x=>x.toLowerCase()));
    tags.push(t('意图 = ','Intent = ')+intent);
    spec.intents=[...names];
  }
  spec.unknown=Boolean(q && !tags.length);
  return {tags,spec,test:(row,entry)=>matchesFilter(filterColumns(row,entry),spec)};
}

async function loadDemo() {
  if(demo) return;
  if(!demoPromise) demoPromise=fetch('./data/quality-demo.json').then(async response=>{
    if(!response.ok) throw Error(t('示例载入失败','Could not load the demo'));
    const data=await response.json();
    demo=data.datasets[0];demoTask=data.task;
  }).finally(()=>{demoPromise=null;});
  await demoPromise;
}
function requestFilter() {
  page=0;filterPending=true;filteredLines=null;
  const {spec}=parseQualityQuery(query,[...new Set(source.rows.map(r=>r.intent).filter(Boolean))]);
  worker.postMessage({type:'filter',serial:++serial,spec:{...spec,kind}});
  paint();
}
function startWorker() {
  filteredLines=null;filterEngine='';filterPending=false;serial++;
  worker?.terminate();
  worker=new Worker(new URL('./quality-worker.js', import.meta.url),{type:'module'});
  const owner=worker;
  worker.onmessage=({data})=>{
    if(worker!==owner) return;
    if(data.type==='scan') {scan=data.scan;if(query||kind) requestFilter();}
    if(data.type==='filtered') {
      if(data.serial!==serial) return;
      filteredLines=data.lines;filterEngine=data.engine;filterPending=false;
    }
    if(data.type==='clean') {preview=data.settingsKey===JSON.stringify(settings)?data.result:null;cleaning=false;}
    if(data.type==='error') {scanError=data.message;cleaning=false;}
    paint();
  };
  worker.onerror=()=>{scanError=t('质检线程运行失败，请重试。','The scan failed. Please retry.');cleaning=false;paint();};
  worker.postMessage({type:'scan',rows:source.rows,benchmarks,limit});
}
async function selectSource() {
  const seq=++generation;
  try {
    if(selection===demoId) await loadDemo();
    if(seq!==generation) return;
    const nextSource=selection===demoId?demo:datasets.find(d=>d.id===selection);
    if(!nextSource) return;
    const nextBench=selection===demoId?demoTask.benchmarks:run.task.benchmarks;
    const key=JSON.stringify([selection,nextSource.id,selection===demoId?demoRevision:run.n,limit]);
    source=nextSource;benchmarks=nextBench;
    if(key!==cacheKey){counts=analyze(source,selection===demoId?demoTask:run.task).complexityCounts;cacheKey=key;scan=null;preview=null;cleaning=false;scanError='';page=0;startWorker();}
    paint();
  } catch(error){if(seq===generation){scanError=error.message;paint();}}
}
function changeSource(id) {
  worker?.terminate();worker=null;cacheKey=null;source=null;scan=null;preview=null;cleaning=false;
  scanError='';selection=id;kind='';difficulty='';query='';page=0;paint();selectSource();
}
export function qualityPage(ds,currentRun,isArchived) {
  datasets=ds;run=currentRun;archived=isArchived;
  if(selection!==demoId&&!ds.some(d=>d.id===selection)) selection=ds.find(d=>d.parent===selection)?.id || demoId;
  queueMicrotask(selectSource);
  return '<div class="quality-lab" id="quality-lab">'+controls()+'</div>';
}
function controls(){
  const options=[[demoId,t('独立演示 · 含已知问题','Sandbox demo · seeded issues')],...datasets.map(d=>[d.id,d.key+' · '+d.name+' v'+d.version])];
  return pane(t('质检对象','Scan a batch'),'funnel',
    '<div class="quality-controls"><label class="field">'+t('数据批次','Dataset')+'<select data-qfield="source">'+options.map(([k,n])=>'<option value="'+esc(k)+'" '+(selection===k?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>'+
    '<label class="field limit-field">'+t('上下文长度阈值（估算）','Estimated context limit')+'<input data-qfield="limit" type="number" min="1" max="10000000" value="'+limit+'"></label></div>'+
    (selection===demoId?(demoRevision?button('reset-demo',t('重置演示样例','Reset demo')):'')+'<p class="quality-help">'+t('在独立样例中核对问题和整改结果。当前工作区的数据可在上方选择。','Explore seeded issues and try cleanup here. Select a workspace batch above to inspect your own data.')+'</p>':''));
}
function metrics() {
  const s=scan.stats, flagged=scan.rows.filter(r=>r.kinds.length).length;
  const metrics=[[t('记录数','Records'),scan.rows.length],[t('需检查的记录','Flagged records'),flagged],[t('估算长度 P95','Est. length P95'),s.p95],['Distinct-1',pct(s.distinct1)],['Distinct-2',pct(s.distinct2)]];
  const max=Math.max(1,...s.bins.map(b=>b.count));
  return pane(t('长度分布与词汇多样性','Length and lexical diversity'),'chart',
    '<div class="quality-metrics">'+metrics.map(([k,v])=>'<div><span>'+k+'</span><b>'+v+'</b></div>').join('')+'</div>'+
    '<div class="quality-bars">'+s.bins.map(b=>'<div><span>'+esc(b.label)+'</span><span class="track"><i style="width:'+(100*b.count/max)+'%"></i></span><strong>'+b.count+'</strong></div>').join('')+'</div>'+
    '<p class="quality-help">'+t('横条按指令、上下文和回答的估算 token 总数分组。Distinct-1/2 是回答中独立一元词和二元词组的占比。','Bars group rows by estimated tokens across prompt, context and response. Distinct-1/2 measure unique response unigrams and bigrams as a share of their totals.')+'</p>');
}
const difficultyReasons = {
  label:['文件自带标签','Supplied label'],
  exception:['题目或上下文含异常处理线索','Exception cue in the prompt or context'],
  dialogue:['保留了之前的用户发言','Prior customer turn in context'],
  conditions:['命中两类及以上条件线索','At least two types of condition cues'],
  default:['未发现多条件或异常处理线索','No multi-condition or exception cue']
};
function difficultySummary(){
  const minimums=(selection===demoId?demoTask:run.task).complexityMin||{};
  const scenes=[...new Set([...Object.keys(counts),...Object.keys(minimums)])];
  const lines=scenes.map(scene=>td(esc(intent(scene)),...tiers.map(tier=>{
    const n=counts[scene]?.[tier]||0, minimum=minimums[scene]?.[tier]||0;
    return minimum ? '<span class="badge tone-'+(n<minimum?'block':'pass')+'">'+n+' / '+minimum+'</span>' : String(n);
  })));
  return pane(t('各场景的样本难度','Sample difficulty by scenario'),'chart',
    table([t('场景','Scenario'),...tiers.map(tier=>t(...tierNames[tier]))],lines)+
    '<p class="quality-help">'+t('仅统计字段完整、语言符合且去重的样本；排除与评测题完全重合的记录，以及启用敏感信息检查时命中的记录。设有要求的格子显示“实有 / 最少”。优先采用交付文件中的难度标签，其余按题目和上下文估算，可在下方核对。',
    'Counts include complete, language-matched, unique samples and exclude exact benchmark matches and rows flagged by an enabled privacy check. Configured cells show observed / minimum. Supplied labels take priority; other rows are estimated from prompt and context. Inspect the evidence below.')+'</p>');
}
function rowText(row) {
  return [row?.instruction,row?.context,row?.response].filter(Boolean).join('\n');
}
function rowEvidence(e) {
  const row=source.rows[e.line-1], flags=e.kinds.map(label).join(' · ') || t('无规则命中','No rule hit');
  const match=e.nearLine?term(t('对照行','Matched row'),'#'+e.nearLine+' · '+pct(e.similarity)+'<br>'+safe(rowText(source.rows[e.nearLine-1]))):'';
  const bench=e.benchmarkIndex!=null?term(t('评测题','Benchmark prompt'),'#'+(e.benchmarkIndex+1)+' · '+safe(benchmarks[e.benchmarkIndex])):'';
  const gram=e.gram?term(t('连续重合片段','Overlapping span'),safe(e.gram)):'';
  return '<details><summary><strong>#'+e.line+'</strong> · '+esc(flags)+' <span class="quality-pair"> — '+esc(maskText(row.instruction).slice(0,64))+'</span></summary><dl>'+
    term(t('记录 ID','Record ID'),safe(e.id))+term(t('难度与依据','Difficulty and basis'),t(...tierNames[e.complexity.tier])+' · '+t(...difficultyReasons[e.complexity.reason]))+term(t('指令','Prompt'),safe(row.instruction))+ (row.context?term(t('上下文','Context'),safe(row.context)):'')+
    term(t('回答','Response'),safe(row.response))+term(t('输出 / 输入长度','Output / input length'),e.outputTokens+' / '+e.inputTokens+' · '+(e.lengthRatio==null?'—':e.lengthRatio.toFixed(2)))+
    (e.pii.length?term(t('敏感类型','Sensitive types'),e.pii.map(esc).join(', ')):'')+match+bench+gram+'</dl></details>';
}
function evidence() {
  const criteria=parseQualityQuery(query,[...new Set(source.rows.map(r=>r.intent).filter(Boolean))]);
  const matches=filteredLines ? filteredLines.map(line=>scan.rows[line-1]) : (filterPending ? [] : scan.rows);
  const entries=difficulty?matches.filter(e=>e.complexity.tier===difficulty):matches;
  page=Math.max(0,Math.min(page,Math.ceil(entries.length/pageSize)-1));
  const types=Object.entries(labels).map(([k])=>'<option value="'+k+'" '+(k===kind?'selected':'')+'>'+label(k)+' ('+(scan.totals[k]||0)+')</option>').join('');
  return pane(t('逐行证据','Record evidence'),'audit','<div class="quality-controls"><label class="field">'+t('问题类型','Issue type')+
    '<select data-qfield="kind"><option value="">'+t('全部记录','All records')+'</option>'+types+'</select></label>'+
    '<label class="field">'+t('样本难度','Sample difficulty')+'<select data-qfield="difficulty"><option value="">'+t('全部难度','All levels')+'</option>'+
    tiers.map(tier=>'<option value="'+tier+'" '+(tier===difficulty?'selected':'')+'>'+t(...tierNames[tier])+'</option>').join('')+'</select></label>'+
    '<label class="field">'+t('用自然语言筛选','Filter in plain language')+'<input data-qfield="query" type="search" value="'+esc(query)+'" placeholder="'+t('金融场景下回复少于 50 字且重复','Finance duplicates with responses under 50 characters')+'"></label>'+button('filter',t('筛选','Filter'))+'</div>'+
    '<p class="quality-help">'+esc(scan.ruleVersion)+' · '+(query&&!criteria.tags.length?t('未识别筛选条件。可组合意图、回答字符数、重复或隐私。','No filters recognized. Combine an intent, response length, duplicates or PII.'):([kind&&label(kind),...criteria.tags].filter(Boolean).map(esc).join(' + ') || t('全部记录','All records')))+' · '+(filterPending?t('查询中…','Filtering…'):entries.length+' '+t('条','matches')+(filterEngine?' · '+esc(filterEngine):''))+'</p>'+
    entries.slice(page*pageSize,(page+1)*pageSize).map(rowEvidence).join('')+
    '<div class="quality-actions">'+button('prev',t('上一页','Previous'),false,page===0)+button('next',t('下一页','Next'),false,(page+1)*pageSize>=entries.length)+button('export',t('导出规则证据 JSON','Export rule evidence'))+'</div>');
}
export function cleanupDiff(beforeRows, result, max=12) {
  let removed=0;
  return result.changes.slice(0,max).map(change=>{
    const before=beforeRows[change.line-1];
    const after=change.action==='remove' ? null : result.rows[change.line-1-removed];
    if (!after) removed++;
    const fields=['id','instruction','context','response','language','intent'].filter(field=>
      after ? before[field]!==after[field] : (['instruction','context','response'].includes(field) && before[field]));
    const diff=fields.map(field=>{
      const redacted=maskText(before[field]).replace(/\[(PHONE|KEY|EMAIL|ID)\]/g,(m,type)=>
        t('〈已遮盖 ','〈redacted ')+type+'〉');
      return '<div><dt>'+esc(field)+'</dt><dd><del>'+esc(redacted)+'</del></dd><dd><ins>'+
        (after?safe(after[field]):t('移除此行','Row removed'))+'</ins></dd></div>';
    }).join('');
    return '<details class="quality-diff"><summary>#'+change.line+' · '+
      (after?t('脱敏','Mask'):t('移除','Remove'))+' · '+change.reasons.map(label).map(esc).join(', ')+
      '</summary><div class="quality-diff-labels" aria-hidden="true"><span>'+t('字段','Field')+'</span><span>'+t('清洗前','Before')+'</span><span>'+t('清洗后','After')+'</span></div><dl>'+diff+'</dl></details>';
  }).join('');
}
function cleanup() {
  const choices={maskPII:t('脱敏隐私信息与密钥','Mask PII and keys'),removeExact:t('去除精确重复','Remove exact duplicates'),removeGarbled:t('去除含乱码标记的行','Remove encoding artifacts'),removeLong:t('去除超过阈值的行','Remove over-limit rows')};
  const content='<div class="quality-checks">'+Object.entries(choices).map(([k,v])=>'<label><input type="checkbox" data-qoption="'+k+'" '+(settings[k]?'checked':'')+'>'+v+'</label>').join('')+'</div>'+
    button('preview',t('预览清洗结果','Preview cleanup'),true,cleaning)+
    (preview?'<p class="quality-help">'+t('清洗前','Before')+' '+source.rows.length+' · '+t('清洗后','After')+' '+preview.rows.length+' · '+t('变更','Changed')+' '+preview.changes.length+'</p>'+
    cleanupDiff(source.rows,preview)+
    '<div class="quality-actions">'+button('apply',selection===demoId?t('在样例中复检','Recheck demo'):t('保存新版本并复检','Save version and recheck'),true,!preview.changes.length || (selection!==demoId&&archived))+
    button('changes',t('导出完整变更','Export all changes'))+'</div>':'');
  const prev=source.lineage;
  return pane(t('清洗与复检','Cleanup and recheck'),'history',content+(prev?'<p class="quality-help">'+t('上次复检','Previous cleanup')+' · '+safe(prev.ruleVersion)+' · '+(prev.changes?.length||0)+' '+t('处变更','changes')+'</p>'+button('lineage',t('导出上次整改记录','Export previous cleanup log')):''));
}
function paint(){
  const el=root();if(!el)return;
  const status=scanError?'<p role="alert">'+esc(scanError)+'</p>'+button('retry',t('重试','Retry')):'<p role="status">'+t('正在分析记录…','Scanning records…')+'</p>';
  el.innerHTML=controls()+(scan&&!scanError?metrics()+difficultySummary()+evidence()+cleanup():status);
}
function saveJSON(name,value){download(name,JSON.stringify(value,null,2),'application/json');}
document.addEventListener('change',event=>{
  const input=event.target;if(!input.closest('#quality-lab'))return;
  if(input.dataset.qfield==='source')changeSource(input.value);
  else if(input.dataset.qfield==='limit'){
    if(input.reportValidity()){limit=Number(input.value);selectSource();}
  } else if(input.dataset.qfield==='kind'){kind=input.value;requestFilter();}
  else if(input.dataset.qfield==='difficulty'){difficulty=input.value;page=0;paint();}
  else if(input.dataset.qoption){settings[input.dataset.qoption]=input.checked;preview=null;paint();}
});
function filter(){query=root().querySelector('[data-qfield="query"]').value.trim();requestFilter();}
document.addEventListener('keydown',e=>{if(e.key==='Enter' && e.target.closest('#quality-lab [data-qfield="query"]')){e.preventDefault();filter();}});
document.addEventListener('click',e=>{
  const b=e.target.closest('#quality-lab [data-ql]');if(!b)return;
  switch(b.dataset.ql){
    case 'retry': changeSource(selection);break;
    case 'reset-demo': demo=null;demoRevision=0;changeSource(demoId);break;
    case 'filter':filter();break;
    case 'prev':page--;paint();break;
    case 'next':page++;paint();break;
    case 'preview':cleaning=true;preview=null;worker.postMessage({type:'clean',options:{...settings},settingsKey:JSON.stringify(settings)});paint();break;
    case 'export':saveJSON('quality-evidence.json',{dataset:source.id,version:source.version,limit,...scan});break;
    case 'changes':saveJSON('cleanup-preview.json',{parent:source.id,ruleVersion:preview.ruleVersion,changes:preview.changes});break;
    case 'lineage':saveJSON('quality-lineage.json',source.lineage);break;
    case 'apply':{
      if(!preview?.changes.length)return;
      if(selection===demoId){
        demoRevision++;
        demo={...demo,id:'quality-demo-v'+(demoRevision+1),version:demoRevision+1,rows:preview.rows,lineage:{parent:demo.id,ruleVersion:preview.ruleVersion,changes:preview.changes}};
        selectSource();
      }else if(!archived){
        document.dispatchEvent(new CustomEvent('quality-clean',{detail:{id:source.id,runNumber:run.n,...preview}}));
      }
      break;
    }
  }
});

export function inspectQualityBatch(id) {
  selection = id;
  kind = ''; difficulty = ''; query = ''; page = 0;
}
