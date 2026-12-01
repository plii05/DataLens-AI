import {contentKey, norm} from './engine.js';
import {language} from './locale.js';
import {esc, intent, pane, table, td} from './ui.js';

const t = (zh, en) => language() === 'en' ? en : zh;
const thresholdKey = 'datalens.synthetic-share-threshold';
let sessionLimit = 20;

// Dataset-level synthetic describes some legacy demonstration fixtures. Only row metadata
// can establish the provenance of a particular record.
export function syntheticFlag(row) {
  const raw = Object.hasOwn(row, 'is_synthetic') ? row.is_synthetic : row.synthetic;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string' && /^(true|false)$/i.test(raw.trim())) return raw.trim().toLowerCase() === 'true';
  return null;
}

export function mixLineage(datasets, results, selection, task = {}, includeExclusions = false) {
  const records = new Map(), exclusions = [];
  function add(row, origin, include, reason) {
    const is_synthetic = syntheticFlag(row);
    const from = {...origin, is_synthetic};
    if (!include) {
      if (includeExclusions) exclusions.push({...from, action:'exclude', reason});
      return;
    }
    const key = contentKey(row);
    if (records.has(key)) {
      if (includeExclusions) exclusions.push({...from, action:'duplicate', kept:records.get(key).from});
      return;
    }
    records.set(key,{from, row:{...row, is_synthetic}});
  }
  const history = task.procurement?.history;
  history?.rows?.forEach((row,index) => add(row,{dataset:history.id,version:history.version ?? 1,line:history.sourceLines?.[index] ?? index+1,baseline:true},true));
  for (const id of selection) {
    const data = datasets.find(d => d.id === id), result = results.find(r => r.id === id);
    if (!data || result?.status !== 'pass') continue;
    const valid = new Set(result.valid);
    const issues = new Map(result.issues.map(i => [i.line,i.kind]));
    data.rows.forEach((row,index) => add(row,{dataset:id,version:data.version,line:index+1},valid.has(index),issues.get(index+1)));
  }
  return {records:[...records.values()],exclusions};
}

export function originShares(records, drafts = []) {
  const counts = new Map(), seen = new Set();
  function count(row, isDraft) {
    const key = contentKey(row);
    if (seen.has(key)) return;
    seen.add(key);
    const scene = norm(row.intent) || 'other';
    if (!counts.has(scene)) counts.set(scene,{scene,total:0,synthetic:0,unknown:0,added:0});
    const bin = counts.get(scene);
    const origin = isDraft ? true : syntheticFlag(row);
    bin.total++;
    if (origin === true) bin.synthetic++;
    if (origin === null) bin.unknown++;
    if (isDraft) bin.added++;
  }
  records.forEach(({row}) => count(row,false));
  drafts.forEach(row => count(row,true));
  return [...counts.values()];
}

export function synthThreshold() {
  try {
    const n = Number(localStorage.getItem(thresholdKey));
    if (Number.isInteger(n) && n>=15 && n<=20) sessionLimit=n;
  } catch { /* Session settings also work without persistent storage. */ }
  return sessionLimit;
}

export function warningStatus(bin,limit) {
  if (100*bin.synthetic > limit*bin.total) return 'above';
  if (100*(bin.synthetic+bin.unknown) > limit*bin.total) return 'uncertain';
  return 'within';
}

function riskTable(counts,limit) {
  const status = {
    above:t('超限 · 复核分布偏移与模型坍缩风险','Above limit · review distribution shift and collapse risk'),
    uncertain:t('来源待核实','Verify unknown origins'),
    within:t('阈值内','Within limit')
  };
  const lines = counts.map(b => td(esc(intent(b.scene)),String(b.total),
    String(b.synthetic),String(b.unknown),(100*b.synthetic/b.total).toFixed(1)+'%',
    esc(status[warningStatus(b,limit)])));
  return table([t('场景','Intent'),t('总数','Total'),t('已知合成','Known synthetic'),t('来源未知','Unknown origin'),
    t('已知合成占比','Known synthetic share'),t('判定','Assessment')],lines);
}

export function syntheticPanel(ds,rs,selection,task = {}) {
  const {records} = mixLineage(ds,rs,selection,task);
  const bins = originShares(records);
  const limit = synthThreshold();
  const choices = Array.from({length:6},(_,i) => i+15).map(n => '<option value="'+n+'" '+(n===limit?'selected':'')+'>'+n+'%</option>').join('');
  return pane(t('分场景合成占比','Synthetic share by intent'),'chart',
    '<div data-synthetic-panel><label class="field">'+t('合成比例预警阈值','Synthetic-share warning limit')+
    ' <select data-synthetic-limit>'+choices+'</select></label><p class="sub">'+
    t('按历史库与当前组合去重后的唯一记录统计。比例分母含来源未知的记录，因此显示值是已知下界。阈值用于人工复核。','Counts cover distinct records in the baseline and selected batches. Unknown origins remain in the denominator, so the displayed share is a lower bound. The threshold triggers human review.')+
    '</p></div>'+ (bins.length?riskTable(bins,limit):'<p>'+t('选择批次后显示占比。','Select a batch to see the breakdown.')+'</p>'));
}

export function forecastPanel(ctx, generated) {
  const {records} = mixLineage(ctx.ds,ctx.rs,ctx.ids,ctx.run.task);
  let bins = originShares(records);
  if (generated) bins = originShares(records,generated).filter(b => b.added);
  else {
    const affected = [];
    let remaining=3;
    for (const [scene,gap] of Object.entries(ctx.gaps)) {
      if (!remaining) break;
      const added = Math.min(gap,remaining);
      if (!added) continue;
      const base = bins.find(b => b.scene===scene) || {scene, total:0, synthetic:0,unknown:0};
      affected.push({...base,added,total:base.total+added,synthetic:base.synthetic+added});
      remaining-=added;
    }
    bins=affected;
  }
  if (!bins.length) return '';
  const title = generated ? t('若接收本次去重草稿','If these distinct drafts are accepted') :
    t('若按当前缺口顺序接收最多三条新草稿','If up to three new drafts are accepted in gap order');
  const limit = synthThreshold();
  const warning = bins.some(b => warningStatus(b,limit)==='above') ? '<p class="callout" role="status">'+t('接收这些草稿可能使部分场景的合成占比超过阈值。','Accepting these drafts could push some intents above the synthetic-share limit.')+'</p>':'';
  return warning+'<details><summary>'+title+' · '+t('预警阈值 ','Warning limit ')+limit+'%</summary>'+riskTable(bins,limit)+'</details>';
}

export function updateThreshold(input) {
  const n = Number(input.value);
  if (Number.isInteger(n) && n>=15 && n<=20) {
    sessionLimit=n;
    try {localStorage.setItem(thresholdKey,String(n));} catch { /* Keep session preference. */ }
  }
}
