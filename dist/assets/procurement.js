import {tour} from './demo-tour.js';
import {language, tr} from './locale.js';
import {contentKey} from './engine.js';
import {badge, esc, pane, table, td} from './ui.js';

const t = (zh, en) => language() === 'en' ? en : zh;
const money = n => n == null ? '—' : n.toLocaleString(language(), {maximumSignificantDigits: 5});
const number = n => n.toLocaleString(language());
const percent = n => (100*n).toLocaleString(language(), {maximumFractionDigits: 1}) + '%';
const ratio = (n, total) => total ? n / total : 0;
const storageKey = 'datalens.procurement.v1';
let session = {quotes: {}, budget: '', minYield: '80'};
try {
  const saved = tour ? null : JSON.parse(localStorage.getItem(storageKey));
  if (saved && typeof saved.quotes === 'object' && saved.quotes !== null) session = saved;
} catch { /* Use session values when storage is unavailable. */ }
let datasets = [], results = [], reference = '', addedCounts = null, purchaseTask = {}, purchaseVersions = {};
const EMPTY_REFERENCE = '__empty_baseline__';

// Revisions inherit the nearest explicit term, including an explicitly cleared quote.
function inherited(dataset, versions, edits, defaults) {
  const visited = new Set();
  for (let d=dataset; d && !visited.has(d.id); d=versions[d.parent]) {
    visited.add(d.id);
    if (Object.hasOwn(edits ?? {},d.id)) return edits[d.id];
    if (Object.hasOwn(defaults ?? {},d.id)) return defaults[d.id];
  }
  return undefined;
}

export function priceOf(dataset, task={}, versions={}) {
  return numericValue(inherited(dataset, versions, session.quotes, task.procurement?.quotes));
}

function termsFor(dataset, task, versions) {
  const terms = inherited(dataset, versions, session.settlements, task.procurement?.settlements);
  return terms ?? {mode:'package', tiers:[{from:1,rate:''}]};
}

function validTiers(tiers) {
  if (!Array.isArray(tiers) || !tiers.length) return null;
  const checked = [];
  for (const tier of tiers) {
    const from = numericValue(tier?.from), rate = numericValue(tier?.rate);
    const previous = checked.at(-1);
    if (!Number.isSafeInteger(from) || (previous ? from<=previous.from : from!==1) || rate==null) return null;
    checked.push({from,rate});
  }
  return checked;
}

export function settlementQuote(dataset, task={}, versions={}) {
  const terms = termsFor(dataset,task,versions);
  if (terms.mode==='increment') {
    const tiers=validTiers(terms.tiers);
    return tiers ? {mode:'increment',tiers} : null;
  }
  if (terms.mode!=='package') return null;
  const price=priceOf(dataset,task,versions);
  return price==null ? null : {mode:'package',price};
}

// A tier applies only to new records at or above its starting ordinal.
export function settlementAmount(quote, netNewCount) {
  if (typeof quote==='number') return numericValue(quote);
  if (quote?.mode==='package') return numericValue(quote.price);
  if (quote?.mode!=='increment' || !Number.isSafeInteger(netNewCount) || netNewCount<0) return null;
  const tiers=validTiers(quote.tiers);
  if (!tiers) return null;
  let total=0;
  for(let i=0; i<tiers.length && tiers[i].from<=netNewCount; i++) {
    const end=Math.min(netNewCount,(tiers[i+1]?.from ?? Infinity)-1);
    total+=(end-tiers[i].from+1)*tiers[i].rate;
  }
  return Number.isFinite(total) ? Number(total.toFixed(10)) : null;
}

export function numericValue(raw, max = Infinity) {
  if (raw == null || String(raw).trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

export function assessOffer(result, price, budget, minYield) {
  const usable = result.valid.length;
  const unit = price == null || !usable ? null : price / usable;
  const yieldRate = ratio(usable, result.stages[0]);
  let decision;
  if (result.status === 'block') decision = 'reject';
  else if (result.status !== 'pass' || !usable || unit == null || budget == null || minYield == null) decision = 'review';
  else if (unit > budget || 100 * yieldRate < minYield) decision = 'negotiate';
  else decision = 'buy';
  return {decision, unit, yieldRate};
}

function offerLabel(code) {
  const labels = {
    buy: t('推荐采购', 'Buy'), negotiate: t('议价后复核', 'Negotiate and review'),
    reject: t('当前版本拒收', 'Reject this version'), review: t('待核实', 'Review')
  };
  return labels[code];
}

function field(label, control) {
  return '<label class="field">'+esc(label)+control+'</label>';
}
function offerInput(key, value, max) {
  const attrs = max == null ? '' : ' max="'+max+'"';
  return '<input type="number" min="0" step="any" data-p-setting="'+key+'" value="'+esc(value ?? '')+'"'+attrs+'>';
}

function dimensions(result) {
  const [total, fields, lang, usable] = result.stages;
  return [ratio(fields,total),ratio(lang,total),ratio(usable,total),result.score/100];
}
const axes = () => [t('完整率','Completeness'),t('语言符合率','Language match'),t('有效率','Usable yield'),t('覆盖得分','Coverage score')];

function profile(dataset, result) {
  const values = dimensions(result);
  const pos = (i,v) => [[68,58-44*v],[68+44*v,58],[68,58+44*v],[68-44*v,58]][i].join(',');
  const points = values.map((v,i) => pos(i,v)).join(' ');
  const legend = axes().map((label,i) => '<div><dt>'+label+'</dt><dd>'+percent(values[i])+'</dd></div>').join('');
  return '<figure class="proc-profile"><figcaption>'+esc(dataset.name)+' · v'+Number(dataset.version)+'</figcaption>'+
    '<div><svg viewBox="0 0 136 116" aria-hidden="true" focusable="false">'+
    '<path class="proc-grid" d="M68 14L112 58 68 102 24 58Z M68 36L90 58 68 80 46 58Z M68 14V102 M24 58H112"/>'+
    '<polygon class="proc-poly" points="'+points+'"/>'+values.map((v,i)=>{const [x,y]=pos(i,v).split(',');return '<circle cx="'+x+'" cy="'+y+'" r="2.4"/>';}).join('')+
    '</svg><dl>'+legend+'</dl></div></figure>';
}

function additionalCounts() {
  const baseline = datasets.find(d => d.id === reference);
  const baseResult = results.find(r => r.id === reference);
  const history = purchaseTask.procurement?.history;
  const useHistory = history && reference===history.id;
  if (reference!==EMPTY_REFERENCE && !useHistory && (!baseline || !baseResult)) return null;
  const referenceRows = useHistory ? history.rows : (baseResult?.valid ?? []).map(i => baseline.rows[i]);
  const seen = new Set(referenceRows.map(contentKey));
  const lookup = new Map(datasets.map(d => [d.id,d]));
  return new Map(results.map(r => {
    const d = lookup.get(r.id);
    const added = r.valid.reduce((n,i) => n + Number(!seen.has(contentKey(d.rows[i]))), 0);
    return [r.id,added];
  }));
}

function decisionResults(d, r, extra) {
  const terms=settlementQuote(d,purchaseTask,purchaseVersions);
  const packagePrice=priceOf(d,purchaseTask,purchaseVersions);
  const full=d.scope==='full';
  const amount=full ? settlementAmount(terms,extra) : null;
  const isIncrement=termsFor(d,purchaseTask,purchaseVersions).mode==='increment';
  const denominator=isIncrement ? extra : r.valid.length;
  const target=numericValue(session.budget);
  const minYield=numericValue(session.minYield,100);
  const assessment=assessOffer(r,amount,target,minYield);
  let decision=assessment.decision;
  if (isIncrement && r.status==='pass') {
    if (amount==null || !denominator || target==null || minYield==null) decision='review';
    else if (amount/denominator>target || 100*assessment.yieldRate<minYield) decision='negotiate';
    else decision='buy';
  }
  return {
    packageUnit: money(full && packagePrice!=null && r.stages[0] ? packagePrice/r.stages[0] : null),
    usableUnit:money(full && amount!=null && r.valid.length ? amount/r.valid.length : null),
    added: extra==null ? '—' : number(extra),
    amount:money(amount),
    incremental:money(extra>0 && amount!=null ? amount/extra : null),
    verdict:offerLabel(decision)
  };
}

function applyValues() {
  const root=document.getElementById('procurement');
  if (!root) return;
  for (const [i,d] of datasets.entries()) {
    const cells=root.querySelectorAll('[data-quote-index="'+i+'"] [data-p-cell]');
    const values=decisionResults(d,results.find(r=>r.id===d.id),addedCounts?.get(d.id));
    for (const cell of cells) cell.textContent=values[cell.dataset.pCell];
  }
}

function termEditor(d) {
  const terms=termsFor(d,purchaseTask,purchaseVersions);
  const isIncrement=terms.mode==='increment';
  const quote=priceOf(d,purchaseTask,purchaseVersions);
  const tiers=terms.tiers?.length ? terms.tiers : [{from:1,rate:''}];
  const option=(v,l)=>'<option value="'+v+'" '+(terms.mode===v?'selected':'')+'>'+l+'</option>';
  let html=field(t('结算方式','Settlement method'),'<select data-p-mode>'+
    option('package',t('整包买断','Fixed package price'))+
    option('increment',t('按有效新增条数结算','Pay per net-new record'))+'</select>')+
    field(t('整包报价','Package quote'),'<input class="proc-price" data-p-price type="number" min="0" step="any" value="'+esc(quote??'')+'">');
  if (isIncrement) {
    html+='<div class="proc-tiers">'+tiers.map((tier,i)=>'<div class="proc-tier">'+
      field(t('从第几条起','Starting at record'),'<input class="proc-price" data-p-tier="from" data-i="'+i+'" type="number" min="1" step="1" '+(i===0?'readonly ':'')+'value="'+esc(tier.from)+'">')+
      field(t('每条单价','Price per record'),'<input class="proc-price" data-p-tier="rate" data-i="'+i+'" type="number" min="0" step="any" value="'+esc(tier.rate)+'">')+
      (i?'<button type="button" data-p-remove="'+i+'">'+t('删除此档','Remove tier')+'</button>':'')+'</div>').join('')+
      '<button type="button" data-p-add>'+t('添加价格档位','Add price tier')+'</button>'+
      '<small data-p-invalid aria-live="polite">'+(!validTiers(tiers)?t('请填写各档单价，起算条数须逐档递增。','Enter each rate and use increasing starting quantities.'):'')+'</small></div>';
  }
  return html;
}

function settings() {
  const history = purchaseTask.procurement?.history;
  const historyOption = history ? '<option value="'+esc(history.id)+'" '+(history.id===reference?'selected':'')+'>'+esc(history.name)+'</option>' : '';
  const options = historyOption + datasets.map(d=>'<option value="'+esc(d.id)+'" '+(reference===d.id?'selected':'')+'>'+esc(d.name)+' · v'+Number(d.version)+'</option>').join('');
  return '<div class="proc-settings">'+
    field(t('可接受的每条成本上限','Unit cost ceiling'),offerInput('budget',session.budget))+
    field(t('最低有效率（%）','Minimum usable yield (%)'),offerInput('minYield',session.minYield,100))+
    field(t('对照批次（计算新增成本）','Reference batch for incremental cost'),'<select data-p-reference><option value="">'+t('选择对照批次','Choose a reference')+'</option><option value="'+EMPTY_REFERENCE+'" '+(reference===EMPTY_REFERENCE?'selected':'')+'>'+t('从零采购（没有历史数据）','Start from zero (no owned records)')+'</option>'+options+'</select>')+
    '</div><p class="note">'+t('所有报价使用同一币种。议价时，整包方案按可用样本计算每条成本，按增量结算的方案按净新增样本计算。','Use one currency. For the unit cost ceiling, divide the package price by usable records, or the incremental payment by net-new records.')+'</p>';
}

export function procurementPage(ds, rs, mode, task={}, versions={}) {
  purchaseTask=task; purchaseVersions=versions;
  datasets = ds;
  results = rs;
  if (reference!==EMPTY_REFERENCE && !ds.some(d=>d.id===reference) && reference!==task.procurement?.history?.id) reference=task.procurement?.history?.id||'';
  const byId = new Map(rs.map(r=>[r.id,r]));
  addedCounts = additionalCounts();
  const headings = [t('批次 / 来源','Batch / source'),tr('决策'),t('有效 / 交付','Usable / delivered'),t('报价与结算方式','Quote and terms'),t('整包单价（按交付量）','Package price / delivered'),t('净新增条数','Net-new records'),t('预计结算金额','Estimated payment'),t('每条可用成本','Cost / usable'),t('每条净新增成本','Cost / net-new record'),t('采购建议','Advice')];
  const currency=task.procurement?.currency;
  if(currency) headings[6]+=' ('+currency+')';
  const rows = ds.map((d,index) => {
    const r=byId.get(d.id), values=decisionResults(d,r,addedCounts?.get(d.id));
    const output=k=>'<span data-p-cell="'+k+'">'+esc(values[k])+'</span>';
    return td('<strong>'+esc(d.name)+'</strong> · v'+Number(d.version)+'<br><small>'+esc(d.source)+'</small>',badge(r.status,mode),number(r.valid.length)+' / '+number(r.stages[0])+'<br><small>'+percent(ratio(r.valid.length,r.stages[0]))+'</small>','<div class="proc-terms" data-p-id="'+esc(d.id)+'">'+termEditor(d)+'</div>',output('packageUnit'),output('added'),output('amount'),output('usableUnit'),output('incremental'),output('verdict')).replace('<tr>','<tr data-quote-index="'+index+'">');
  });
  const profiles = ds.map(d=>profile(d,byId.get(d.id))).join('');
  return '<div id="procurement">'+pane(t('采购条件','Purchase criteria'),'gear',settings())+
    pane(t('批次成本比较','Batch costs'),'compare',table(headings,rows)+'<p class="note">'+t('净新增只统计与所选对照批次不重复的可用记录。按增量结算时，各档单价只用于该档内的新增记录，零新增的应付金额为零。这里按单个批次试算；组合采购会再扣除所选批次之间的重复。完整交付后可试算，验收通过后才可纳入采购组合。报价保存在当前浏览器。','Net-new records exclude matches against the selected reference. Each tier charges only the records in that band. Zero net-new means zero incremental payment. This table estimates each batch independently; a mix also deducts overlaps across selected batches. Full deliveries can be estimated; only accepted deliveries are purchasable. Quotes are saved in this browser.')+'</p>')+
    pane(t('质量雷达图','Quality profiles'),'chart','<p class="sub">'+t('从顶部顺时针依次为完整率、语言符合率、有效率和覆盖得分。各轴均为 0–100%。','Clockwise from the top: completeness, language match, usable yield, and coverage score. Each axis ranges from 0 to 100%.')+'</p><div class="proc-profiles">'+profiles+'</div>')+'</div>';
}

function persist() {
  if(tour)return;
  try { localStorage.setItem(storageKey, JSON.stringify(session)); } catch { /* Browser edits still apply for this session. */ }
}

function updateTerms(input, mutate, redraw) {
  const editor=input.closest('[data-p-id]');
  const d=datasets.find(x=>x.id===editor?.dataset.pId);
  if (!d) return;
  const terms=structuredClone(termsFor(d,purchaseTask,purchaseVersions));
  if (!terms.tiers?.length) terms.tiers=[{from:1,rate:''}];
  mutate(terms);
  session.settlements={...session.settlements,[d.id]:terms};
  persist();
  if (redraw) editor.innerHTML=termEditor(d);
  else {
    const status=editor.querySelector('[data-p-invalid]');
    if(status) status.textContent=validTiers(terms.tiers)?'':t('请填写各档单价，起算条数须逐档递增。','Enter each rate and use increasing starting quantities.');
  }
  applyValues();
}

if (typeof document!=='undefined') {
  document.addEventListener('change',event=>{
    const input=event.target;
    if (!input.closest?.('#procurement')) return;
    if (input.hasAttribute('data-p-mode')) return updateTerms(input,terms=>{terms.mode=input.value;},true);
    if (input.hasAttribute('data-p-tier')) return updateTerms(input,terms=>{
      terms.tiers[Number(input.dataset.i)][input.dataset.pTier]=input.value;
    },false);
    if (input.hasAttribute('data-p-reference')) {
      reference=input.value;
      addedCounts=additionalCounts();
    } else {
      if (input.hasAttribute('data-p-price')) session.quotes={...session.quotes,[input.closest('[data-p-id]').dataset.pId]:input.value};
      else if (input.dataset.pSetting==='budget' || input.dataset.pSetting==='minYield') session[input.dataset.pSetting]=input.value;
      else return;
      persist();
    }
    applyValues();
  });
  document.addEventListener('click',event=>{
    const input=event.target.closest?.('#procurement [data-p-add],#procurement [data-p-remove]');
    if (!input) return;
    updateTerms(input,terms=>{
      if(input.hasAttribute('data-p-add')) terms.tiers.push({from:Number(terms.tiers.at(-1).from)+1,rate:''});
      else terms.tiers.splice(Number(input.dataset.pRemove),1);
    },true);
  });
}
