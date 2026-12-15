import {deliveryEvaluator} from './delivery-metrics.js';
import {analyze, contentKey, kinds, norm} from './engine.js';
import {benchmarkMatcher, scanRows, ruleVersion} from './deep-scan.js';
import {language, evidenceLabel, tr} from './locale.js';
import {maskText, sensitiveFields} from './pii.js';
import {btn, csv, download, empty, esc, pane, runName, table, td} from './ui.js';
import {zipTextFiles} from './training-zip.js';

const t = (zh,en) => language()==='en' ? en : zh;
const percent = n => n==null ? '—' : (100*n).toFixed(1)+'%';
const demoVendors = new Map([['Batch-A · Value Desk','Value Desk'],['Batch-B · Route Desk','Route Desk'],['Batch-C · Account Escalations','Account Escalations']]);
function authoredFixture(d) {
  return d.source==='DataLens · 项目编写 / Authored fixture' && demoVendors.has(d.name);
}

export function supplierName(d) {
  if (!d) return '';
  if (String(d.supplier||'').trim()) return String(d.supplier).trim();
  if (authoredFixture(d)) return demoVendors.get(d.name);
  return '';
}

export function supplierInput(d) {
  return '<label class="field">'+t('供应商名称','Supplier name')+
    '<input name="supplier" maxlength="120" value="'+esc(supplierName(d))+'" placeholder="'+t('填写签约名称，后续批次沿用同一名称','Use the same supplier name across deliveries')+'"></label>';
}

// A row can match a benchmark even when the current issue filter is a different kind.
export function issueCSV(datasets,results,task,issueKey='',issueType='') {
  const match=benchmarkMatcher(task.benchmarks);
  const byId=new Map(results.map(r=>[r.id,r]));
  const rows=[[t('候选','Batch'),t('版本','Version'),t('记录序号','Row'),t('记录ID','Record ID'),
    t('问题','Issue'),t('原因','Reason'),t('脱敏指令','Masked prompt')]];
  for(const d of datasets){
    if(issueKey && d.key!==issueKey)continue;
    for(const q of byId.get(d.id).issues){
      if(issueType && issueType!==q.kind)continue;
      const prompt=d.rows[q.line-1].instruction;
      const hidden=q.kind==='overlap'||match(prompt);
      rows.push([d.key,d.version,q.line,q.id,tr(kinds[q.kind]),q.detail,
        hidden?'[BENCHMARK]':prompt].map(v=>maskText(v)));
    }
  }
  return csv(rows);
}

export const deliveryKey=d=>authoredFixture(d)?'fixture:'+d.name:'delivery:'+d.id;
const profileCache = new WeakMap();
export function supplierHistory(state, through=Infinity) {
  let cache=profileCache.get(state);
  if (!cache) { cache=new Map(); profileCache.set(state,cache); }
  if (cache.has(through)) return cache.get(through);
  const profiles=new Map(), deliveries=new Set();
  for (const run of state.runs) {
    if (run.n>through) break;
    let assess;
    for (const id of run.ids) {
      const d=state.versions[id];
      if (!d || d.parent) continue;
      // Opening the built-in case again creates new snapshot IDs for the same fictional delivery.
      const key=deliveryKey(d);
      if (deliveries.has(key)) continue;
      deliveries.add(key);
      const supplier=supplierName(d);
      if (!supplier) continue;
      assess??=deliveryEvaluator(run.task);
      const r=analyze(d,run.task),metrics=assess(d);
      const supplierKey=norm(supplier);
      let profile=profiles.get(supplierKey);
      if (!profile) {
        profile={supplier,deliveries:0,passed:0,leakedDeliveries:0,leakedRows:0,exact:0,ngram:0,
          duplicateRateSum:0,measuredDeliveries:0,latest:run.at,latestBatch:d.name};
        profiles.set(supplierKey,profile);
      }
      profile.deliveries++;
      if (r.status==='pass') profile.passed++;
      if (metrics.overlap) profile.leakedDeliveries++;
      profile.leakedRows+=metrics.overlap;
      profile.exact+=metrics.exact;
      profile.ngram+=metrics.ngram;
      if (metrics.duplicateRate!=null) {
        profile.duplicateRateSum+=metrics.duplicateRate;
        profile.measuredDeliveries++;
      }
      profile.latest=run.at;
      profile.latestBatch=d.name;
    }
  }
  const result=[...profiles.values()].map(p=>({...p,firstPassRate:p.passed/p.deliveries,
    meanDuplicateRate:p.measuredDeliveries ? p.duplicateRateSum/p.measuredDeliveries : null}));
  cache.set(through,result);
  return result;
}

export function supplierHistoryPane(state, through) {
  const profiles=supplierHistory(state,through);
  return pane(t('供应商历史表现','Supplier track record'),'history',
    '<a class="btn link" href="#suppliers">'+t('逐批查看整改与成本趋势','View rechecks and costs by delivery')+'</a>'+
    (profiles.length ? table([t('供应商','Supplier'),t('首次交付批次','First deliveries'),t('平均重复率','Mean duplicate rate'),
      t('评测题重合','Benchmark overlap'),t('一次通过率','First-pass rate')],
    profiles.map(p=>td(esc(p.supplier),p.deliveries,percent(p.meanDuplicateRate),
      p.leakedRows+t(' 条，涉及 ',' rows across ')+p.leakedDeliveries+t(' 批',' deliveries')+
        '<br><small>'+t('完全匹配 ','Exact ')+p.exact+' · '+t('片段匹配 ','13-gram ')+p.ngram+'</small>',
      percent(p.firstPassRate)+' ('+p.passed+'/'+p.deliveries+')'))) : empty(t('导入时填写供应商名称，即可积累该供应商的验收记录。','Name a supplier when importing a delivery to start its track record.'))) +
    '<p class="note">'+t('每批按首次交付时的标准统计一次。重复率按批取平均，分母是字段完整且语言符合要求的行数，重复包括批内和历史库精确重复。评测命中按原始交付行统计，完全匹配优先于连续 13 词元片段匹配，每行只计一次。','Each delivery is assessed once under its original requirements. Duplicate rates include exact in-batch and inventory matches among complete, language-matching rows, averaged across measurable batches. Each submitted row counts once, with exact matches taking precedence over 13-gram hits.')+'</p>');
}

export function supplierRiskNotice(state, through) {
  const profiles=supplierHistory(state,through);
  const risks=profiles.filter(p=>p.passed<p.deliveries || p.leakedRows || p.meanDuplicateRate>=0.5);
  if (!risks.length) return '';
  return '<details><summary>'+t('历史交付中需要留意的供应商','Suppliers to review based on past deliveries')+' ('+risks.length+')</summary>'+
    risks.map(p=>'<p><b>'+esc(p.supplier)+'</b> · '+t('首次验收通过 ','Passed on first delivery ')+p.passed+'/'+p.deliveries+
      (p.leakedRows?' · '+t('评测题重合 ','Benchmark overlaps ')+p.leakedRows:'')+
      (p.meanDuplicateRate>=0.5?' · '+t('平均重复率 ','Mean duplicate rate ')+percent(p.meanDuplicateRate):'')+'</p>').join('')+'</details>';
}

const reasons={
 field:['缺少指令或回答','Missing prompt or response','补齐缺失字段后重新交付。','Supply both fields and resubmit.'],
 language:['语言不符','Language requirement mismatch','核实内容与语言标记，替换不符合目标语言的样本。','Verify the text and language tag, then replace out-of-scope samples.'],
 duplicate:['批内重复','Exact duplicate in delivery','保留一条，移除其余重复样本。','Keep one copy and remove duplicates.'],
 overlap:['与完整评测题重合','Exact benchmark match','移除命中样本，使用独立采集的样本补足。','Remove the match and provide an independently sourced replacement.'],
 pii:['含敏感信息','Sensitive data','替换敏感片段，并检查同一记录中的其他字段。','Replace sensitive spans and check the other fields in the same row.'],
 historical:['与历史库重复','Already in inventory','核对合同对新增数据的约定，标记或替换重复项。','Verify incremental-delivery terms and flag or replace the match.'],
 fuzzy:['疑似近似重复','Possible near-duplicate','对照关联行核实，再决定是否替换。','Compare the referenced row before replacing it.'],
 ngram:['与评测题片段重合','Shared benchmark fragment','核实共用片段的来源，并提交说明或替换样本。','Verify the shared passage and supply its provenance or replace it.'],
 toxicity:['疑似有害措辞','Potentially harmful language','结合上下文人工复核措辞。','Review the wording in context.'],
 bias:['疑似偏见表达','Possible biased language','结合上下文复核，修订有偏见的表达。','Review in context and revise biased wording.'],
 garbled:['含乱码','Garbled text','重新编码并检查可读性。','Repair the encoding and confirm readability.'],
 long:['样本过长','Long sample','核对目标模型的上下文限制。','Check the target context window.']
};
const kindText = (kind,index=0) => reasons[kind][index+(language()==='en'?1:0)];
const maskedExamples={
  PHONE:['联系电话','Contact number','+•• ••• ••• ••••'],
  EMAIL:['联系邮箱','Contact email','•••@•••.•••'],
  ID:['证件号码','Identity document','••••••••••••••••••'],
  KEY:['访问密钥','Access key','sk-••••••••']
};
function rowExamples(row) {
  const examples=[];
  for (const field of sensitiveFields) {
    const types=new Set();
    maskText(row[field],types);
    for (const category of types) {
      const [zh,en,pattern]=maskedExamples[category];
      const label=t(zh+'：',en+': ');
      examples.push({field,category,before:label+pattern,after:label+'['+category+']'});
    }
  }
  return examples;
}

// Only generated reason labels, logical row numbers and category placeholders leave the application.
// The notification never includes a raw prompt, record ID, matched benchmark or provider contact.
export function supplierFeedback(d,run) {
  const assessment=analyze(d,run.task);
  const scan=scanRows(d.rows,run.task.benchmarks);
  const owned=new Set((run.task.procurement?.history?.rows||[]).map(contentKey));
  const issues=new Map(), counts=Object.create(null);
  function add(line,kind,reference=null) {
    if (!issues.has(line)) issues.set(line,new Map());
    if (issues.get(line).has(kind)) return;
    issues.get(line).set(kind,{kind,reference});
    counts[kind]=(counts[kind]||0)+1;
  }
  for (const issue of assessment.issues) if (Object.hasOwn(reasons,issue.kind)) add(issue.line,issue.kind);
  for (const i of assessment.valid) if (owned.has(contentKey(d.rows[i]))) add(i+1,'historical');
  for (const m of scan.rows) {
    for (const flag of m.kinds) {
      const kind=({missing:'field',exact:'duplicate',benchmark:'overlap'})[flag]||flag;
      if (!Object.hasOwn(reasons,kind)) continue;
      if (kind==='duplicate' && Number.isSafeInteger(m.nearLine)) {
        add(m.line,kind,m.nearLine);
        issues.get(m.line).get(kind).reference=m.nearLine;
      } else add(m.line,kind,kind==='fuzzy'?m.nearLine:null);
    }
  }
  const rows=[...issues].sort(([a],[b])=>a-b).map(([line,kinds])=>({
    line,issues:[...kinds.values()],examples:rowExamples(d.rows[line-1])
  }));
  return {status:assessment.status,failures:assessment.failures,unknown:assessment.unknown,counts,rows,ruleVersion:scan.ruleVersion};
}

export function supplierFeedbackFiles(d,run) {
  const f=supplierFeedback(d,run);
  const heading=t('供应商整改与复核通知单','Supplier remediation and review notice');
  const batch=maskText(d.name).replace(/[\r\n]/g,' ');
  const vendor=maskText(supplierName(d)).replace(/[\r\n]/g,' ')||t('供方','Supplier');
  const status={pass:t('符合本次验收要求','Meets acceptance requirements'),block:t('退回整改','Return for remediation'),review:t('待补充材料或核实','Evidence or review required')}[f.status];
  const lines=[heading,'',vendor+' · '+batch+' · v'+d.version,runName(run)+' · '+run.at,'',
    t('验收结论','Decision')+' — '+status,
    ...[...f.failures,...f.unknown].map(v=>'• '+maskText(evidenceLabel(v))),'',
    t('共检查 ','Checked ')+d.rows.length+t(' 条样本，',' rows; ')+f.rows.length+t(' 条需要核对。',' rows have findings.'),
    ...Object.entries(f.counts).map(([k,n])=>'• '+kindText(k)+' × '+n),'',
    t('请按附件逐项反馈，注明原记录序号、处理方式及新版本号。需要整改时，请重新提交完整交付文件，并附上变更说明。','Reply to each finding with the original row number, action and replacement version. When remediation is required, resubmit the full delivery with a change log.'),'',
    t('记录序号从 1 开始，以本次交付文件中的数据记录为准。同一条记录可能命中多个检查项。复核提示不自动构成拒收理由。隐私示例仅展示命中字段及替换规范。','Indices are 1-based logical records in this delivery. A record may have several findings. Review flags alone do not require rejection. Privacy examples show field names and replacement conventions.'),
    t('深度检查规则版本','Deep scan version')+' '+ruleVersion];
  const ledger=[[t('交付版本','Delivery version'),t('原记录序号','Logical row'),t('问题','Finding'),t('关联行号','Related row'),t('处理要求','Requested action')]];
  const examples=[[t('原记录序号','Logical row'),t('字段','Field'),t('类别','Type'),t('整改前（已隐藏）','Before (withheld)'),t('规范替换示例','Replacement example')]];
  for (const row of f.rows) {
    for (const issue of row.issues) ledger.push([d.version,row.line,kindText(issue.kind),issue.reference||'',kindText(issue.kind,2)]);
    for (const x of row.examples) examples.push([row.line,x.field,x.category,x.before,x.after]);
  }
  return {'notice.txt':'\uFEFF'+lines.join('\r\n'),'issues.csv':csv(ledger),'redaction-examples.csv':csv(examples)};
}

export function downloadSupplierFeedback(d,run) {
  if (!d) return;
  const safeKey=String(d.key).replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,80)||'delivery';
  download(runName(run)+'-'+safeKey+'-v'+d.version+'-supplier-feedback.zip',zipTextFiles(supplierFeedbackFiles(d,run)),'application/zip');
}

export function supplierFeedbackPane(ds) {
  return pane(t('给供应商的整改通知','Supplier feedback packages'),'file',
    '<p class="sub">'+t('按批次下载通知单、逐行问题清单和脱敏示例，供供应商核对后重新交付。','Download a notice, row-by-row findings and masked examples for a supplier to review and resubmit.')+'</p>'+
    ds.map(d=>'<div class="dec-row"><div><b>'+esc(d.name)+'</b><small> · v'+Number(d.version)+'</small></div>'+
      btn(t('下载反馈包','Download feedback'),'supplier-feedback','download','','data-id="'+esc(d.id)+'"')+'</div>').join(''));
}
