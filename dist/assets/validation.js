import data from '../data/squad-validation.json' with {type:'json'};
import {language} from './locale.js';
import {pane,table,td} from './ui.js';

const t=(zh,en)=>language()==='en'?en:zh;
const {audit:a,sample,simulation:sim}=data;
const n=x=>x.toLocaleString('en-US');
const pct=(x,places=2)=>(100*x).toFixed(places)+'%';
const stat=(label,value)=>'<div><small>'+label+'</small><b>'+value+'</b></div>';
let limit=60;

function plans(){
  const labels={budget:t('覆盖优先','Coverage first'),quality:t('质量优先','Quality first'),full:t('成本优先 · 补齐目标','Least cost to fill targets')};
  const rows=sim.plans.filter(p=>p.budget===limit).map(p=>td('<strong>'+labels[p.mode]+'</strong>',p.ids.join(' + '),
    '$'+p.cost+(p.cost>limit?'<br><small class="over-limit">'+t('超预算 ','Over by ')+'$'+(p.cost-limit)+'</small>':''),
    n(p.netNew),pct(p.quality,3),'<div class="coverage-mini"><span class="strategy-track"><i style="width:'+pct(p.score)+'"></i></span>'+pct(p.score)+'</div>'));
  return table([t('策略','Strategy'),t('批次','Batches'),t('支出','Spend'),t('净新增','Net new'),t('初交质量','Initial quality'),t('加权覆盖','Coverage')],rows);
}
export function validationPane(){
  const stats='<div class="delivery-counts">'+stat(t('训练集记录','Training rows'),n(a.rows))+
    stat(t('对照问题','Dev questions'),n(a.benchmark_rows))+stat(t('过滤后保留','Retained'),n(a.retained))+
    stat(t('保留率','Retention'),pct(a.retained/a.rows))+'</div>';
  const flags=[[t('相同问答与上下文','Exact duplicate records'),a.duplicates],
    [t('命中敏感信息规则','Sensitive pattern hits'),a.pii],
    [t('与开发集问题相同','Exact dev question matches'),a.benchmark],
    [t('连续 13 词重合','13-gram only'),a.ngram]];
  const bars=flags.map(([label,value])=>'<div class="audit-bar"><span>'+label+'</span><div class="strategy-track"><i style="width:'+pct(value/a.duplicates)+'"></i></div><b>'+n(value)+'</b></div>').join('');
  const neighbours=Object.entries(sample.lsa.candidates).map(([cutoff,count])=>td('≥ '+Number(cutoff).toFixed(2),n(count),pct(count/sample.lsa.nonzero)));
  return pane('SQuAD 1.1 · '+t('全量质检','Full audit'),'audit',
    '<p class="sub">'+t('使用公开英文阅读理解数据。原文段落作为上下文，每题取第一条标注答案，用开发集问题排查评测重合。','English reading comprehension. Each record uses the original passage and first answer. Dev questions serve as the benchmark.')+'</p>'+
    stats+'<div class="audit-pair"><div>'+bars+'</div><div class="audit-note"><h3>'+t('为什么只移除 149 条？','Why remove only 149 rows?')+'</h3><p>'+
    t('有 288 条记录的问题与前文相同，但上下文和答案可能不同。精确去重只移除三项都相同的 110 条。另隔离 8 条评测命中和 31 条敏感信息规则命中，后者需人工复核。',
      '288 repeated questions can have different passages or answers. Exact deduplication removes 110 full matches. Eight benchmark matches and 31 sensitive-pattern hits are held out. Sensitive flags require review.')+'</p></div></div>'+
    '<p class="note">'+t('原始数据未发现额外的连续 13 词命中。另用独立对照样本验证，完全匹配和片段匹配均被隔离，未命中样本保留。','No additional 13-gram matches were observed. Independent controls confirmed both exact and fragment quarantine, and retained the unrelated prompt.')+'</p>',
    '<a class="btn link" href="./data/squad-validation.json" download>'+t('下载实测数据','Download metrics')+'</a>')+
    pane(t('采购策略模拟','Simulated procurement'),'compare',
      '<p class="sub">'+t('从固定的 10,000 条抽样中按疑问词分为四批，模拟已持有 998 条。报价、场景与目标均为实验设定。选择预算比较不同方案。','Four question-type batches from a fixed 10,000-row sample, with 998 simulated owned rows. Quotes, scenarios and goals are illustrative. Select a budget to compare.')+'</p>'+
      '<div class="audit-choices" role="group" aria-label="'+t('模拟预算','Simulation budget')+'">'+[...new Set(sim.plans.map(p=>p.budget))].map(b=>'<button type="button" data-audit-limit="'+b+'" aria-pressed="'+(b===limit)+'">$'+b+'</button>').join('')+'</div>'+
      '<div id="audit-plans" aria-live="polite">'+plans()+'</div><details><summary>'+t('查看批次、报价和目标','Inspect offers and targets')+'</summary>'+
      table([t('批次','Batch'),t('问题首词','First word'),t('原始','Raw'),t('保留','Retained'),t('库存','Owned'),t('报价','Price'),t('目标','Target'),t('权重','Weight')],
        sim.batches.map(b=>td(b.id,b.intent,n(b.raw),n(b.retained),n(b.owned),'$'+b.price,n(sim.goals[b.intent]),sim.weights[b.intent])))+'</details>'+
      '<p class="note">'+t('初交质量按规则合格行占比计算。追求更高比例可能只买一个小批次，仍须检查业务覆盖。','Quality measures first-delivery rule compliance. Optimizing this rate may buy a single small batch. Review coverage before deciding.')+'</p>')+
    pane(t('相似问题复核','Similarity review'),'chart','<div class="audit-pair"><div><p>'+
      t('固定样本中，MinHash 和 Jaccard 将 2,044 条标为近似重复。多道题可能共用同一段原文，因此这些记录留待复核。','MinHash and Jaccard flag 2,044 sampled rows for review. Several distinct questions can share one passage.')+'</p><p>'+
      t('只对问题文本做 LSA 向量比较。9,995 个不同问题中有 9,931 个非零向量。表中统计与此前任一问题达到阈值的问题数，不直接删行。','Question-only LSA yields 9,931 nonzero vectors for 9,995 distinct prompts. Counts show prompts meeting each threshold against an earlier question. No automatic removal.')+'</p></div>'+
      table([t('余弦相似度','Cosine'),t('待核查问题','Candidates'),t('非零向量占比','Share of nonzero')],neighbours)+'</div>'+
      '<p class="note">Rajpurkar et al. (2016) · <a href="https://rajpurkar.github.io/SQuAD-explorer/">SQuAD</a> · CC BY-SA 4.0 · <a href="https://github.com/plii05/DataLens-AI/blob/main/docs/squad.md">'+t('数据来源与复现步骤','Sources and reproduction')+'</a></p>');
}

if(typeof document!=='undefined')document.addEventListener('click',e=>{
  const button=e.target.closest('[data-audit-limit]');
  if(!button)return;
  limit=Number(button.dataset.auditLimit);
  for(const item of button.parentElement.children)item.setAttribute('aria-pressed',String(item===button));
  document.querySelector('#audit-plans').innerHTML=plans();
});
