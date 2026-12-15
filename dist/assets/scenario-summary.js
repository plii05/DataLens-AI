import {forecastDelivery} from './purchase-audit.js';
import {settlementQuote,settlementAmount} from './procurement.js';
import {contentKey, norm} from './engine.js';
import {language} from './locale.js';
import {btn, esc, intent, pane, table, td} from './ui.js';

const t = (zh,en) => language()==='en' ? en : zh;

export function scenarioEvidence(task,datasets,results,versions={}) {
  const history = task.procurement?.history?.rows;
  if (!Array.isArray(history)) return [];
  const owned = new Set();
  const covered = new Map();
  for (const row of history) {
    const key = contentKey(row);
    if (owned.has(key)) continue;
    owned.add(key);
    const scene = norm(row.intent);
    covered.set(scene,(covered.get(scene) || 0)+1);
  }
  const lookup = new Map(results.map(r=>[r.id,r]));
  return datasets.map(d=>{
    const result = lookup.get(d.id);
    const {dataset:preview,result:checked}=forecastDelivery(d,result,task);
    const increments = new Map();
    const overlap=result.valid.reduce((n,i)=>n+Number(owned.has(contentKey(d.rows[i]))),0);
    const ready=checked.status==='pass' && d.scope==='full';
    let added=0;
    if(ready) for(const index of checked.valid) {
      const row=preview.rows[index];
      if(owned.has(contentKey(row))) continue;
      const scene=norm(row.intent);
      increments.set(scene,(increments.get(scene)||0)+1);
      added++;
    }
    const charge=ready ? settlementAmount(settlementQuote(d,task,versions),added) : null;
    const targets = Object.entries(task.goals).map(([scene,goal])=>{
      const gap = Math.max(0,goal-(covered.get(scene)||0));
      return {scene, gap, adds:Math.min(gap,increments.get(scene)||0)};
    }).filter(g=>g.adds>0).sort((a,b)=>b.adds-a.adds);
    return {dataset:d, result, overlap, total:result.valid.length, target:targets[0],forecast:preview!==d,added:ready?added:null,unit:added && charge!=null ? charge/added : null};
  });
}

export function procurementScenarioSummary(task,datasets,results,versions={}) {
  const evidence = scenarioEvidence(task,datasets,results,versions);
  if (!evidence.length) return '';
  const headings = [t('批次','Batch'), t('与历史库重复','Already owned'),
    t('评测与隐私命中','Screening flags'), t('净新增 / 单价','Net new / unit cost'), t('主要缺口贡献','Main gap filled'),t('证据','Evidence')];
  const rows = evidence.map(({dataset,result,overlap,total,target,forecast,added,unit}) => {
    const flags = [];
    if (result.excluded.overlap) flags.push(t('评测重合 ','Benchmark overlaps ')+result.excluded.overlap);
    if (result.excluded.pii) flags.push(t('隐私信息 ','PII rows ')+result.excluded.pii);
    return td(esc(dataset.name)+' · v'+esc(dataset.version),
      total ? overlap+' / '+total+' ('+Math.round(100*overlap/total)+'%)' : '—',
      esc(flags.join(' · ') || t('无命中','None detected')),
      added==null ? '—' : '<strong>'+added+' / '+(unit==null?'—':unit.toLocaleString(language(),{maximumFractionDigits:2})+' '+esc(task.procurement?.currency||''))+'</strong>'+
        (forecast?'<br><small>'+t('整改后预估','After cleanup · estimate')+'</small>':''),
      target ? esc(intent(target.scene))+' · '+target.adds+' / '+target.gap+
        ' ('+Math.round(100*target.adds/target.gap)+'%)' : '—',
      btn(t('深度质检','Inspect batch'),'inspect-quality','','link','data-id="'+esc(dataset.id)+'"'));
  });
  const note = t('历史重合率使用原批次的去重可用量。整改预估先移除评测重合、脱敏并重新验收，再扣除已有库存。单价为单批预计结算额除以净新增条数。正式复检通过后才可采购。',
    'Owned share uses original usable rows. Projections remove benchmark matches, mask sensitive fields and recheck before deducting inventory. Unit cost uses net-new rows. Purchase requires a passed recheck.');
  return pane(t('采购批次与已有库存','Available batches and existing inventory'),'compare',
    table(headings,rows)+'<p class="note">'+esc(note)+'</p>',
    '<a class="link btn" href="#mix">'+t('求解采购组合','Compare purchase plans')+'</a>');
}
