import {contentKey, norm} from './engine.js';
import {language} from './locale.js';
import {btn, esc, intent, pane, table, td} from './ui.js';

const t = (zh,en) => language()==='en' ? en : zh;

export function scenarioEvidence(task,datasets,results) {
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
    const increments = new Map();
    let overlap = 0;
    for (const index of result.valid) {
      const row = d.rows[index];
      if (owned.has(contentKey(row))) overlap++;
      else {
        const scene = norm(row.intent);
        increments.set(scene,(increments.get(scene)||0)+1);
      }
    }
    const targets = Object.entries(task.goals).map(([scene,goal])=>{
      const gap = Math.max(0,goal-(covered.get(scene)||0));
      return {scene, gap, adds:Math.min(gap,increments.get(scene)||0)};
    }).filter(g=>g.adds>0).sort((a,b)=>b.adds-a.adds);
    return {dataset:d, result, overlap, total:result.valid.length, target:targets[0]};
  });
}

export function procurementScenarioSummary(task,datasets,results) {
  const evidence = scenarioEvidence(task,datasets,results);
  if (!evidence.length) return '';
  const headings = [t('批次','Batch'), t('与历史库重复','Already owned'),
    t('评测与隐私命中','Screening flags'), t('可补的主要缺口','Largest potential contribution'),t('证据','Evidence')];
  const rows = evidence.map(({dataset,result,overlap,total,target}) => {
    const flags = [];
    if (result.excluded.overlap) flags.push(t('评测重合 ','Benchmark overlaps ')+result.excluded.overlap);
    if (result.excluded.pii) flags.push(t('隐私信息 ','PII rows ')+result.excluded.pii);
    return td(esc(dataset.name)+' · v'+esc(dataset.version),
      total ? overlap+' / '+total+' ('+Math.round(100*overlap/total)+'%)' : '—',
      esc(flags.join(' · ') || t('无命中','None detected')),
      target ? esc(intent(target.scene))+' · '+target.adds+' / '+target.gap+
        ' ('+Math.round(100*target.adds/target.gap)+'%)' : '—',
      btn(t('深度质检','Inspect batch'),'inspect-quality','','link','data-id="'+esc(dataset.id)+'"'));
  });
  const note = t('历史重合率以批内去重后的可用记录为分母。缺口贡献按单批独立估算，未通过验收的批次须先整改。',
    'Owned share uses usable, internally deduplicated records. Contributions are estimated separately for each batch. Flagged batches must pass recheck before purchase.');
  return pane(t('采购批次与已有库存','Available batches and existing inventory'),'compare',
    table(headings,rows)+'<p class="note">'+esc(note)+'</p>',
    '<a class="link btn" href="#mix">'+t('求解采购组合','Compare purchase plans')+'</a>');
}
