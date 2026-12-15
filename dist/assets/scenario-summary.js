import {deliveryEvaluator} from './delivery-metrics.js';
import {forecastDelivery} from './purchase-audit.js';
import {settlementQuote,settlementAmount} from './procurement.js';
import {contentKey, trainingCheck} from './record-rules.js';
import {language} from './locale.js';
import {btn, esc, intent, pane, table, td} from './ui.js';

const t = (zh,en) => language()==='en' ? en : zh;

export function scenarioEvidence(task,datasets,results,versions={}) {
  const history = task.procurement?.history?.rows;
  if (!Array.isArray(history)) return [];
  const owned = new Set(), check=trainingCheck(task), evaluate=deliveryEvaluator(task);
  const covered = new Map();
  for (const row of history) {
    const key = contentKey(row);
    if (owned.has(key)) continue;
    owned.add(key);
    const {scene,reason}=check(row);
    if(reason)continue;
    covered.set(scene,(covered.get(scene) || 0)+1);
  }
  const lookup = new Map(results.map(r=>[r.id,r]));
  return datasets.map(d=>{
    const result = lookup.get(d.id);
    const {dataset:preview,result:checked}=forecastDelivery(d,result,task);
    const increments = new Map();
    const overlap=result.valid.reduce((n,i)=>n+Number(owned.has(contentKey(d.rows[i]))),0);
    const ready=checked.status==='pass' && d.scope==='full';
    let added=0,trainable=0;
    if(ready) for(const index of checked.valid) {
      const row=preview.rows[index];
      if(owned.has(contentKey(row))) continue;
      added++;
      const {scene,reason}=check(row);
      if(reason)continue;
      increments.set(scene,(increments.get(scene)||0)+1);
      trainable++;
    }
    const charge=ready ? settlementAmount(settlementQuote(d,task,versions),added) : null;
    const targets = Object.entries(task.goals).map(([scene,goal])=>{
      const gap = Math.max(0,goal-(covered.get(scene)||0));
      return {scene, gap, adds:Math.min(gap,increments.get(scene)||0)};
    }).filter(g=>g.adds>0).sort((a,b)=>b.adds-a.adds);
    return {dataset:d, result, screening:evaluate(d), overlap, total:result.valid.length, target:targets[0],forecast:preview!==d,added:ready?added:null,trainable:ready?trainable:null,unit:trainable && charge!=null ? charge/trainable : null};
  });
}

export function procurementScenarioSummary(task,datasets,results,versions={}) {
  const evidence = scenarioEvidence(task,datasets,results,versions);
  if (!evidence.length) return '';
  const headings = [t('批次','Batch'), t('与历史库重复','Already owned'),
    t('评测与隐私命中','Screening flags'), t('可训练新增 / 单价','Trainable gain / cost per row'), t('主要缺口贡献','Main gap filled'),t('证据','Evidence')];
  const rows = evidence.map(({dataset,screening,overlap,total,target,forecast,added,trainable,unit}) => {
    const flags = [];
    if (screening.exact) flags.push(t('评测重合 ','Benchmark overlaps ')+screening.exact);
    if (screening.ngram) flags.push(t('评测片段 ','Benchmark fragments ')+screening.ngram);
    if (screening.pii) flags.push(t('隐私信息 ','PII rows ')+screening.pii);
    return td(esc(dataset.name)+' · v'+esc(dataset.version),
      total ? overlap+' / '+total+' ('+Math.round(100*overlap/total)+'%)' : '—',
      esc(flags.join(' · ') || t('无命中','None detected')),
      added==null ? '—' : '<strong>'+trainable+' / '+(unit==null?'—':unit.toLocaleString(language(),{maximumFractionDigits:2})+' '+esc(task.procurement?.currency||''))+'</strong>'+
        (added!==trainable?'<br><small>'+t('计费净新增 ','Net new ')+added+'</small>':'')+(forecast?'<br><small>'+t('整改后预估','After cleanup · estimate')+'</small>':''),
      target ? esc(intent(target.scene))+' · '+target.adds+' / '+target.gap+
        ' ('+Math.round(100*target.adds/target.gap)+'%)' : '—',
      btn(t('深度质检','Inspect batch'),'inspect-quality','','link','data-id="'+esc(dataset.id)+'"'));
  });
  const note = t('历史重合率使用原批次的去重可用量。整改预估先移除评测重合、脱敏并重新验收，再扣除已有库存。单价为单批预计结算额除以默认过滤后、采样前的可训练新增条数。正式复检通过后才可采购。',
    'Owned share uses original usable rows. Projections remove benchmark matches, mask sensitive fields and recheck before deducting inventory. Unit cost uses net-new rows after default filters and before sampling. Purchase requires a passed recheck.');
  return pane(t('采购批次与已有库存','Available batches and existing inventory'),'compare',
    table(headings,rows)+'<p class="note">'+esc(note)+'</p>',
    '<a class="link btn" href="#mix">'+t('求解采购组合','Compare purchase plans')+'</a>');
}
