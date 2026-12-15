import {analyze, cleanRows, norm, statuses} from './engine.js';
import {supplierName,deliveryKey} from './supplier.js';
import {originalVersion,deliveryEvaluator} from './delivery-metrics.js';
import {purchaseReceipt} from './purchase-audit.js';
import {language,tr} from './locale.js';
import {maskText} from './pii.js';
import {esc,empty,pane,table,td} from './ui.js';

const t=(zh,en)=>language()==='en'?en:zh;
const pct=n=>n==null?'—':(100*n).toFixed(1)+'%';
const clean=value=>esc(maskText(value));
const cache=new WeakMap();

// A run can be a replay, an edit of the acceptance policy or a purchase snapshot.
// Only the first appearance of a new version changes the quality timeline.
export function supplierTrends(state,through=Infinity){
  const groups=new Map(),batches=new Map(),seen=new Set();
  for(const run of state.runs){
    if(run.n>through)break;
    let evaluate;
    for(const id of run.ids){
      if(seen.has(id))continue;
      seen.add(id);
      const d=state.versions[id],root=originalVersion(d,state.versions);
      const key=deliveryKey(root),supplier=supplierName(root)||supplierName(d);
      if(!supplier)continue;
      let entry=batches.get(key);
      if(!entry){
        evaluate??=deliveryEvaluator(run.task);
        const original=analyze(root,run.task);
        const first={...evaluate(root),status:original.status,version:root.version};
        entry={root:root.id,batch:root.name,at:run.at,run:run.n,first,latest:first,latestId:root.id,
          purchase:null,criteria:run.task};
        batches.set(key,entry);
        const name=norm(supplier);
        if(!groups.has(name))groups.set(name,{supplier,deliveries:[]});
        groups.get(name).deliveries.push(entry);
      }
      if(entry.root!==root.id || entry.latestId===id || d.version<=entry.latest.version)continue;
      const assess=entry.criteria===run.task?(evaluate??=deliveryEvaluator(run.task)):deliveryEvaluator(entry.criteria);
      entry.latest={...assess(d),status:analyze(d,entry.criteria).status,version:d.version};
      entry.latestId=d.id;
      entry.purchase=null;
    }
    for(const b of run.purchase?.batches||[]){
      const d=state.versions[b.id];
      if(!d)continue;
      const entry=batches.get(deliveryKey(originalVersion(d,state.versions)));
      if(entry?.latestId!==d.id)continue;
      entry.purchase={run:run.n,currency:run.purchase.currency,netNew:b.net_new,
        unit:b.amount!=null&&b.net_new>0?b.amount/b.net_new:null};
    }
  }
  return [...groups.values()].map(({supplier,deliveries})=>{
    const passed=deliveries.filter(d=>d.first.status==='pass').length;
    const failed=deliveries.filter(d=>d.first.status==='block');
    const recovered=failed.filter(d=>d.latest.status==='pass').length;
    for(const entry of deliveries)delete entry.criteria;
    return {supplier,deliveries,passed,firstPass:passed/deliveries.length,failed:failed.length,recovered};
  });
}

function bar(value,secondary=false){
  return '<div class="trend-meter'+(secondary?' before':'')+'"><meter value="'+(value??0)+'" min="0" max="1" aria-label="'+pct(value)+'"></meter>'+pct(value)+'</div>';
}
function cost(entry){
  const snap=entry.purchase;
  return snap?.unit==null?'—':snap.unit.toLocaleString(language(),{maximumFractionDigits:4})+' '+clean(snap.currency||'')+
    '<br><small>RUN-'+snap.run+' · '+t('净增 ','Net new ')+snap.netNew+'</small>';
}
export function trendView(group){
  const {deliveries,firstPass,failed,recovered,passed}=group,latest=deliveries.at(-1);
  const stats=[[t('交付批次','Deliveries'),deliveries.length],[t('一次通过率','First-pass rate'),pct(firstPass)],
    [t('整改后通过 / 初交未通过','Recovered / initially blocked'),recovered+' / '+failed],
    [t('最近初交重复率','Latest initial duplicates'),pct(latest.first.duplicateRate)]];
  const detail=deliveries.length>1?'<p class="sub">'+t('一次通过 ','First-pass count ')+passed+' / '+deliveries.length+
    ' · '+t('按首次交付顺序排列，浅色为初版，深色为最新版本。','In delivery order. Muted bars show first delivery, solid bars the latest version.')+'</p>':
    '<p class="sub">'+t('当前只有一次交付。新批次沿用同一供应商名称后，可逐批对比。','One delivery recorded. Use the same supplier name for subsequent batches to compare them.')+'</p>';
  return '<div class="delivery-counts">'+stats.map(([key,value])=>'<div><small>'+key+'</small><b>'+value+'</b></div>').join('')+'</div>'+detail+
    table([t('首次交付 / 批次','First seen / batch'),t('验收结果','Decision'),t('合格行占比','Clean share'),
      t('重复率','Duplicates'),t('完全匹配 / 片段匹配 / 敏感行','Exact / 13-gram / sensitive'),t('每条净新增成本','Cost / net new')],
      deliveries.map(x=>{
        const a=x.first,b=x.latest,changed=x.latestId!==x.root;
        const pair=(f)=>f(a)+(changed?'<br>→ '+f(b):'');
        const meter=k=>(changed?bar(a[k],true):'')+bar(b[k]);
        return td(clean(x.at.slice(0,10))+'<br><strong>'+clean(x.batch)+'</strong>',
          pair(v=>'v'+v.version+' · '+esc(tr(statuses[v.status]))),meter('rate'),meter('duplicateRate'),
          pair(v=>v.exact+' / '+v.ngram+' / '+v.pii),cost(x));
      }));
}
let selected='',profiles=[];
export function trendPane(state,through,demo){
  let snapshot=cache.get(state);
  if(!snapshot||snapshot.through!==through){
    snapshot={through,profiles:supplierTrends(state,through)};cache.set(state,snapshot);
  }
  profiles=snapshot.profiles;
  const active=Math.max(0,profiles.findIndex(p=>p.supplier===selected));
  const control=profiles.length?'<label class="field trend-filter">'+t('供应商','Supplier')+
    '<select id="trend-supplier">'+profiles.map((p,i)=>'<option value="'+i+'" '+(active===i?'selected':'')+'>'+clean(p.supplier)+'</option>').join('')+'</select></label>':'';
  const demoNote=demo?'<p class="callout">'+t('模拟案例 · 三次独立交付、两次整改，报价仅用于演示。','Simulation · Three deliveries and two revisions with illustrative prices.')+'</p>':
    '<a class="btn link" href="?tour=trends#suppliers">'+t('打开三期模拟案例','Open the three-delivery example')+'</a>';
  return pane(t('逐批交付与整改','Deliveries and rechecks'),'history',demoNote+control+
    '<div id="trend-detail">'+(profiles.length?trendView(profiles[active]):empty(t('导入交付时填写供应商名称后可查看趋势。','Name the supplier when importing a delivery.')))+'</div>'+
    '<p class="note">'+t('同一批次的新版沿用初交标准复算。评测按原始行统计，完全匹配和片段匹配不重复计数。合格行剔除缺字段、语言不符、批内重复、评测题或连续 13 词命中、敏感及待核实记录。重复率涵盖批内和已有库存。净新增单价取该版本最近一次保存组合的预计金额，未保存、未报价或零新增显示为 —。',
      'Rechecks use the original criteria. Exact and fragment counts are mutually exclusive per submitted row. Clean rows exclude missing fields, language mismatches, duplicates within a batch, benchmark and 13-gram hits, sensitive fields and pending labels. Duplicate rates include inventory. Costs use the last saved estimate for that version. A dash means no saved price or no net gain.')+'</p>');
}
if(typeof document!=='undefined')document.addEventListener('change',event=>{
  if(event.target.id!=='trend-supplier')return;
  const group=profiles[Number(event.target.value)];
  selected=group.supplier;
  document.getElementById('trend-detail').innerHTML=trendView(group);
});

// An isolated in-memory history built from the authored sample, never from user records.
export function trendExample(fixture){
  const state={revision:0,versions:{},runs:[]};
  const [a,b,c]=fixture.datasets;
  const inputs=[a,b,c],prices=[20,44,30];
  inputs.forEach((source,i)=>{
    const task=structuredClone(fixture.task),id='demo-trend-'+i;
    const d={...structuredClone(source),id,supplier:'North Desk',source:'DataLens · Simulation',
      name:'North Desk · '+['Sep','Oct','Nov'][i],key:'A'};
    task.procurement.quotes={[id]:prices[i]};task.procurement.settlements={};
    const append=(version,day)=>{
      state.versions[version.id]=version;
      const run={n:++state.revision,task,at:'2026-'+['09','10','11'][i]+'-'+day+'T08:00:00Z',
        ids:[version.id],reason:'打开采购案例',selection:null};
      const result=analyze(version,task);
      if(result.status==='pass'){
        run.selection=run.ids;
        run.purchase=purchaseReceipt([version],[result],run.ids,task,state.versions);
      }
      state.runs.push(run);
    };
    append(d,'01');
    if(i<2){
      const rows=cleanRows(d,task);
      append({...d,id:id+'-v2',parent:id,version:2,claimed:rows.length,note:'深度清洗',
        rows:rows.map(r=>({...r,response:maskText(r.response)}))},'08');
    }
  });
  return state;
}
