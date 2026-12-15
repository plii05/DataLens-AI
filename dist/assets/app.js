import {validationPane} from './validation.js';
import {trendPane,trendExample} from './supplier-trends.js';
import {tour, tourNext, demoWorkspace} from './demo-tour.js';
import {explicitRecords,supportingRecords,citationLink,recordEvidence} from './record-evidence.js';
import {issueCSV,supplierFeedbackPane,downloadSupplierFeedback,supplierHistoryPane,supplierRiskNotice,supplierInput,supplierName} from './supplier.js';
import {appliedReceipt,purchaseReceipt,receiptLines,receiptPane,pricedForecast,forecastLine} from './purchase-audit.js';
import {trainingPanel} from './training-export.js';
import {complexityGoalFields,readComplexityGoals} from './complexity-form.js';
import {solverPane, updateSandbox, semanticTable, decisionSummary, proposedMix} from './mix-solver.js';
import {syntheticPanel,mixLineage,updateThreshold,synthThreshold} from './provenance.js';
import {tr, message, language, setPreference, evidenceLabel, eventLabel} from './locale.js';
import {qualityPage,inspectQualityBatch} from './quality-lab.js';
import {procurementPage} from './procurement.js';
import {modelPage} from './model-lab.js';
import {procurementScenarioSummary} from './scenario-summary.js';
import {parseGate} from './gates.js';
import {contentKey,analyze,ordered,portfolio,recommend,delta,cleanRows,report,kinds,statuses,fmt,norm} from './engine.js';
import {intentControls,classifyMapped,previewTable,intentEvidence,reviewRowsLink} from './intent-import.js';
import {parseFile,mapRows} from './import.js';
import {loadState,saveState,storageLabel} from './store.js';
import {icon,esc,btn,mark,badge,pane,empty,intent,date,runName,table,td,download,csv,keyname,gapChart} from './ui.js';
const $=s=>document.querySelector(s), root=$('#root'), modal=$('#modal');
let useSavedPrices=true;
let state,run,ds,rs,archive=null,menu=false,busy=false,query='',statusFilter='',issueKey='',issueType='overlap',issuePage=0,mix=[],mixAt='',qa=[],qaAt='',focusRestore=null,toastTimer;
const nav=[['overview',"决策总览",'dashboard'],['compare',"候选对比",'compare'],['issues',"问题与复检",'audit'],['mix',"组合补数",'mix'],['qa',"证据问答",'chat'],['runs',"运行档案",'history'],['quality','深度质检','audit'],['procurement','采购对比','chart'],['models','模型评估','flask'],['suppliers','供应商趋势','history'],['validation','公开数据验证','chart']];
const subtitles={suppliers:'按首次交付比较质量、复检与净新增成本。',validation:'核对 SQuAD 真实样本的质检结果与模拟采购方案。',quality:'检查原始记录，预览清洗结果并按版本复检。',procurement:'比较批次的质量、覆盖和单位成本。',models:'评估回答质量，探索语义主题，按覆盖缺口生成草稿。',overview:"查看当前任务的筛选结果、质量证据与候选决策。",compare:"在同一套标准下比较每个数据版本，查看证据和评分依据。",issues:"定位到原始记录，保留交付版本，再按原标准复检。",mix:"按选择顺序合并合格候选，计算独立贡献与剩余缺口。",qa:"根据当前运行的实测指标与记录，查询每项结论的依据。",runs:"查看历史任务、候选版本与当时使用的验收标准。"};
const route=()=>nav.find(n=>n[0]===location.hash.slice(1))?.[0]||'overview';
const dsBy=id=>ds.find(d=>d.id===id), rBy=id=>rs.find(r=>r.id===id);
function toast(s){$('#toast').textContent=s;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',4500);}
function dialog(title,html,drawer=false){modal.classList.toggle('evidence-drawer',drawer);if(!modal.open)focusRestore=document.activeElement;modal.innerHTML='<header><h2>'+esc(title)+'</h2>'+btn('×','close','','flat',("aria-label=\""+tr("关闭")+"\""))+'</header><div class="modalbody">'+html+'</div>';modal.setAttribute('aria-label',title);if(!modal.open)modal.showModal();}
function close(){if(modal.open)modal.close();}
modal.addEventListener('close',()=>{focusRestore?.focus?.();focusRestore=null;});
const option=(v,l,s)=>'<option value="'+esc(v)+'" '+(s===v?'selected':'')+'>'+esc(l)+'</option>';
const dataAttr=id=>'data-id="'+esc(id)+'"';
const buttonD=(txt,act,id,ic='',cl='link')=>btn(txt,act,ic,cl,dataAttr(id));
const actPage=(txt,page)=>'<a class="link btn" href="#'+page+'">'+esc(txt)+'</a>';
const stageNames=["交付记录","字段完整","语言符合","去重可用"];
function compute(){run=state.runs.find(r=>r.n===archive)||state.runs.at(-1);ds=run.ids.map(id=>state.versions[id]);rs=ds.map(d=>{const result=analyze(d,run.task);return {...result,failures:result.failures.map(evidenceLabel),unknown:result.unknown.map(evidenceLabel),issues:result.issues.map(issue=>({...issue,detail:evidenceLabel(issue.detail)}))};});if(mixAt!==run.n){useSavedPrices=true;mix=run.selection?[...run.selection]:ordered(rs).filter(r=>r.status==='pass').slice(0,1).map(r=>r.id);mixAt=run.n;}if(qaAt!==run.n){qa=[];qaAt=run.n;}}
function appendRun(next,task,ids,reason,selection=null){const n=(next.runs.at(-1)?.n||0)+1;next.runs.push({n,at:new Date().toISOString(),reason,task,ids,selection});next.revision=n;}
async function commit(task,ids,reason,version,selection=null){
  if(busy)return;busy=true;
  try{const next={versions:{...state.versions},runs:[...state.runs],revision:state.revision};
    const added=version ? (Array.isArray(version) ? version : [version]) : [];
    for(const dataset of added) {
      if(Object.hasOwn(next.versions,dataset.id)) throw Error(tr('版本编号冲突'));
      next.versions[dataset.id]=dataset;
    }
    appendRun(next,task,ids,reason,selection);
    if(selection)next.runs.at(-1).purchase=purchaseReceipt(ds,rs,selection,task,state.versions);
    if(!tour)await saveState(next,state.revision);
    state=next;archive=null;compute();close();render();toast(eventLabel(reason)+' · '+runName(run));}
  catch(e){toast(e.message);throw e;}finally{busy=false;}
}
async function procurementDemo() {
  const response=await fetch('./data/procurement-demo.json');
  if(!response.ok) throw Error(tr('示例文件读取失败'));
  return response.json();
}
async function openProcurementDemo() {
  if(busy) return;
  const demo=await procurementDemo();
  const quotes=Object.create(null), settlements=Object.create(null);
  for(const d of demo.datasets) {
    const quote=demo.task.procurement.quotes[d.id];
    const terms=demo.task.procurement.settlements?.[d.id];
    if(Object.hasOwn(state.versions,d.id)) d.id=crypto.randomUUID();
    quotes[d.id]=quote;
    if(terms)settlements[d.id]=terms;
  }
  demo.task.procurement.quotes=quotes;
  demo.task.procurement.settlements=settlements;
  await commit(demo.task,demo.datasets.map(d=>d.id),'打开采购案例',demo.datasets);
}
async function start(){try{state=tour==='trends'?trendExample(await procurementDemo()):tour?demoWorkspace(await procurementDemo(),tour):await loadState();if(!state){const demo=await procurementDemo();
    state={revision:0,versions:Object.fromEntries(demo.datasets.map(d=>[d.id,d])),runs:[]};appendRun(state,demo.task,demo.datasets.map(d=>d.id),'打开采购案例');
    try{await saveState(state,0);}catch(e){const existing=await loadState();if(!existing)throw e;state=existing;}}
    compute();render();if(tour)await enterTour();if(!tour && storageLabel==='本机 SQLite'){try{modelAvailable=(await (await fetch('./api/assistant')).json()).configured;if(route()==='qa')view();}catch{modelAvailable=false;}}}catch(e){root.innerHTML='<div class="boot">'+empty(tr("载入失败：")+e.message)+btn(tr("重新载入"),'reload')+'</div>';}}
function taskLabel(task){
  return tr(task.name);
}
function themeControl(){
  const dark=document.documentElement.dataset.theme==='dark';
  const label=tr(dark?'切换为浅色外观':'切换为深色外观');
  return `<button type="button" data-act="toggle-theme" class="theme-control" title="${label}" aria-label="${label}">${icon(dark?'sun':'moon')}<span>${tr(dark?'浅色':'深色')}</span></button>`;
}
function preferenceControls(){
  const current=language();
  const langButton=(value,label)=>`<button type="button" data-act="set-language" data-value="${value}" lang="${value}" aria-label="${value==='en'?'English':'中文'}" aria-pressed="${current===value}">${label}</button>`;
  return `<div class="language-picker" role="group" aria-label="${tr('界面语言')}">${langButton('zh-CN','中文')}${langButton('en','EN')}</div>
    ${themeControl()}`;
}
function render(){
  const page=route(),title=tr(nav.find(n=>n[0]===page)[1]);
  const overlap=rs.reduce((sum,r)=>sum+r.excluded.overlap,0);
  const navLink=([id,label,ic])=>`<a href="#${id}" ${id===page?'class="active" aria-current="page"':''}>${icon(ic)}<span>${tr(label)}</span>${id==='issues'&&overlap?'<small>'+overlap+'</small>':''}</a>`;
  const demoLink=page==='overview' && !run.task.procurement?.settlements && !archive && ds.length>0 ? btn(tr('打开采购案例'),'open-procurement-demo','book') : '';
  const createTask=page==='overview'?btn(tr('新建采购任务'),'new-task','plus'):'';
  const controls=['suppliers','validation'].includes(page)&&!tour&&!archive?'':tour?'<a class="btn" href="./#overview">'+tr('返回我的工作台')+'</a>':archive?btn(tr('返回最新运行'),'latest','history','primary'):demoLink+createTask+btn(tr('需求设置'),'task','gear')+btn(tr('导入数据'),'import','upload','primary');
  document.title='DataLens AI · '+tr('数据决策工作台');
  root.innerHTML=`<div class="app"><aside class="side ${menu?'open':''}">
    <a class="brand" href="#overview"><img src="./assets/brand.svg" alt=""><span>DataLens <b>AI</b></span></a>
    <div class="side-title">${tr('工作空间')}</div><nav>${nav.slice(0,4).map(navLink).join('')}</nav>
    <div class="side-title">${tr('分析工具')}</div><nav>${nav.slice(4).map(navLink).join('')}</nav>
    <div class="side-foot"><a href="./downloads/datalens-ai.zip" download>${icon('download')}${tr('下载项目源码')}</a></div>
  </aside><div class="body"><header class="top"><div class="crumb">
    ${btn('','menu','menu','mobile flat','aria-label="'+tr('打开或关闭导航')+'" aria-expanded="'+menu+'"')}
    <span class="crumb-root">${icon('stack')}${tr('工作台')}</span><span class="slash">/</span><strong>${title}</strong>
    </div><div class="topright"><span class="sync-text" title="${tr(tour?'仅用于本次演示':storageLabel+'已保存')}">${icon('disk')}${tr(tour?'演示工作区':storageLabel)}</span>${preferenceControls()}</div></header>
    <main class="main" id="content" tabindex="-1"><div class="pagehead"><div><h1>${title}</h1><p class="desc">${tr(subtitles[page])}</p></div><div class="actions">${controls}</div></div>
    ${archive?'<div class="callout">'+tr('历史快照 · ')+runName(run)+' · '+esc(date(run.at))+'</div><br>':''}
    <div id="view" class="layout-main"></div>${tourNext()}</main></div></div>`;
  view();
}
function view(){const p=route();
 if(!ds.length && !['runs','suppliers','validation'].includes(p)){
   const add=archive?'':btn(tr('导入首批交付数据'),'import','upload','primary');
   $('#view').innerHTML=pane(tr('正在进行的数据采购任务'),'target','<h3>'+esc(taskLabel(run.task))+'</h3><p>'+tr('已设置采购需求，目前还没有待验收的数据集。')+'</p>')+pane(tr('等待供应商交付'),'stack','<p>'+tr('验收标准已保存。导入第一批数据后，即可查看质检和采购结果。')+'</p>'+add)+supplierHistoryPane(state,run.n);
   return;
 }
 $('#view').innerHTML=({overview,compare,issues,suppliers:()=>trendPane(state,run.n,tour==='trends'),validation:validationPane,mix:mixView,qa:qaView,runs,quality:()=>qualityPage(ds,run,!!archive),procurement:()=>procurementPage(ds,rs,run.task.mode,run.task,state.versions)+supplierHistoryPane(state,run.n),models:()=>modelPage(ds,rs,run,mix,!!archive)}[p])();}
function candidateSummary(parts) {
  const total = parts.reduce((sum, part) => sum + part.count, 0);
  let offset = 0;
  const arcs = parts.filter(part => part.count > 0).map(part => {
    const width = 100 * part.count / total;
    const start = offset;
    offset += width;
    return `<circle cx="50" cy="50" r="44" fill="none" stroke="${part.color}" stroke-width="10" pathLength="100" stroke-dasharray="${width} ${100-width}" stroke-dashoffset="${-start}"/>`;
  }).join('');
  const legend = parts.map(part =>
    `<div><i class="swatch" style="--sw:${part.color}"></i>${tr(part.label)}<b>${part.count}</b></div>`
  ).join('');
  return `<div class="hero-side"><div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true">${arcs}</svg><div><b>${total}</b><small>${tr('候选版本')}</small></div></div><div class="hero-key">${legend}</div></div>`;
}
function overview(){
 const pass=rs.filter(r=>r.status==='pass').length,block=rs.filter(r=>r.status==='block').length,review=rs.length-pass-block;
 const stages=[0,1,2,3].map(i=>rs.reduce((s,r)=>s+r.stages[i],0)),bad=rs.reduce((s,r)=>s+r.excluded.overlap,0);
 const top=ordered(rs).find(r=>r.status==='pass'),risk=rs.find(r=>r.status==='block'),wait=rs.find(r=>r.status==='review');
 const decisionCounts = [
   {label:statuses.pass, count:pass, color:'var(--chart-pass)'},
   {label:statuses.block, count:block, color:'var(--chart-block)'},
   {label:statuses.review, count:review, color:'var(--chart-review)'}
 ];
 const intents = Object.keys(run.task.goals).map(intent).join(tr('、'));
 const selecting=run.task.mode==='selection';
 const objective=selecting?tr('比较供应商交付的数据，选出能补齐目标场景的训练样本。'):tr('逐批核对交付数据与约定标准，决定接收、退回整改或补充材料。');
 const title=run.task.name==='英文客服指令微调' && selecting?tr('为英文客服模型挑选微调训练数据'):taskLabel(run.task);
 const hero = `<section class="hero"><div>
   <div class="eyebrow">${icon('target')}${tr('正在进行的数据采购任务')}</div><h2>${esc(title)}</h2>
   <p>${esc(objective)}</p>
   <p><strong>${tr('本次评估的数据集')}</strong> · ${ds.slice(0,3).map(d=>esc(d.name)).join(tr('、'))}${ds.length>3?' '+esc(message('等 {count} 批',{count:ds.length})):''}</p>
   <p><strong>${tr('需要覆盖的场景')}</strong> · ${esc(intents)}</p>
   <div class="tags"><span>${tr(run.task.mode==='acceptance'?'交付验收':'训练数据选型')}</span><span>${esc(run.task.language.toUpperCase())}</span><span class="mono">${runName(run)}</span></div>
   </div>${candidateSummary(decisionCounts)}</section>`;
 const kpis=[[tr("批内去重后"),fmt(stages[3]),tr("含待整改批次"),'stack'],[tr("合格候选"),pass+' / '+rs.length,tr("符合当前验收要求"),'audit'],[tr("评测重合记录"),fmt(bad),tr("去重后命中指定评测集"),'issue'],[tr("目标意图"),Object.keys(run.task.goals).length,tr("按类别设置覆盖目标"),'target']];
 const kpi='<div class="kpis">'+kpis.map(([l,n,s,i])=>'<section class="kpi"><span class="ico-box">'+icon(i)+'</span><span class="label">'+l+'</span><b>'+n+'</b><small>'+s+'</small></section>').join('')+'</div>';
 const row=(r,txt)=>r?'<div class="dec-row">'+mark(r.key)+'<div><b>'+esc(dsBy(r.id).name)+'</b><p>'+esc(txt)+'</p></div>'+buttonD(tr("证据"),'detail',r.id)+'</div>':'';
 const f='<div class="funnel">'+stages.map((n,i)=>'<button data-act="stage" data-stage="'+i+("\" title=\""+tr("查看该阶段记录")+"\"><span>")+tr(stageNames[i])+'</span><span class="track"><i style="width:'+(100*n/Math.max(stages[0],1))+'%;--bar:'+['var(--funnel-1)','var(--funnel-2)','var(--funnel-3)','var(--funnel-4)'][i]+'"></i></span><span class="mono">'+fmt(n)+'</span></button>').join('')+("</div><p class=\"note\">"+tr("点击阶段可查看记录。评测重合在去重后单独判定。")+"</p>");
 return hero+kpi+procurementScenarioSummary(run.task,ds,rs,state.versions)+'<div class="grid2">'+pane(tr("可用样本漏斗"),'funnel',f)+pane(tr("决策摘要"),'flag',(row(top,tr("合格候选中覆盖得分最高"))+row(risk,risk?.failures[0])+row(wait,wait?.unknown[0]))||empty(tr("暂无候选")))+'</div>'+pane(tr("候选数据集"),'stack',candidateTable(ds),actPage(tr("完整对比"),'compare'));
}
function candidateTable(list){return list.length?table([tr("候选版本"),tr("交付记录"),tr("可用样本"),tr("覆盖得分"),tr("决策"),''],list.map(d=>{const r=rBy(d.id);return td('<div class="name">'+keyname(d)+'</div>','<span class="mono">'+fmt(d.rows.length)+'</span>','<span class="mono">'+fmt(r.valid.length)+'</span>','<span class="mono">'+r.score+' / 100</span>',badge(r.status,run.task.mode),buttonD(tr("查看"),'detail',d.id));})):empty(tr("没有符合筛选条件的候选。"));}
function compare(){return pane(tr("候选版本对比"),'compare',("<div class=\"filters\"><input id=\"search\" aria-label=\""+tr("按候选名或编号搜索")+"\" placeholder=\""+tr("按名称或编号搜索")+"\" value=\"")+esc(query)+("\"><select id=\"status-filter\" aria-label=\""+tr("决策状态")+"\">")+option('',tr("所有状态"),statusFilter)+Object.entries(statuses).map(([v,l])=>option(v,tr(l),statusFilter)).join('')+'</select></div><div id="compare-table">'+filteredTable()+("</div><p class=\"note\">"+tr("先筛出符合验收要求的批次，再按场景覆盖得分排序。得分按各场景的达标比例和权重计算。")+"</p>"),'<div class="actions">'+btn(tr("离线实验"),'experiments','flask')+btn(tr("导出报告"),'report','download')+'</div>')+
 pane(tr("任务覆盖对比"),'chart',table([tr("意图目标"),...ds.map(d=>d.key+' · '+d.name)],Object.entries(run.task.goals).map(([k,n])=>td(esc(intent(k))+' · '+n,...ds.map(d=>'<span class="mono">'+fmt(rBy(d.id).counts[k]||0)+'</span>')))));}
function filteredTable(){return candidateTable(ordered(rs).filter(r=>(!statusFilter||r.status===statusFilter)&&norm(r.key+' '+dsBy(r.id).name).includes(norm(query))).map(r=>dsBy(r.id)));}
function measurementSummary(r){
 const [raw,fields,lang,unique]=r.stages.map(fmt);
 return message('实测读取 {raw} 条，字段完整 {fields} 条，语言符合 {lang} 条，去重后可用 {unique} 条。',{raw,fields,lang,unique})+' '+
   message('评测重合：{prompts} 条不同指令，涉及 {records} 条记录。',{prompts:r.hitPrompts,records:r.excluded.overlap});
}
function detail(id){
 const d=dsBy(id),r=rBy(id);if(!d)return;
 const real=r.failures.concat(r.unknown,(r.deviations||[]).map(x=>tr('可议价偏差')+' · '+x));
 dialog(d.key+' · '+d.name+' / v'+d.version,'<div class="form"><div class="hstack">'+badge(r.status,run.task.mode)+'<span class="runid">'+runName(run)+'</span></div><div class="callout">'+(real.length?real.map(esc).join(tr("。")):tr("符合本次任务的全部验收要求。覆盖得分 ")+r.score+tr(" / 100。"))+("</div><h3>"+tr("来源声明")+"</h3><dl class=\"kv\"><dt>"+tr("来源")+"</dt><dd>")+esc(d.synthetic?tr(d.source):d.source)+("</dd><dt>"+tr("授权说明")+"</dt><dd>")+esc((d.synthetic?tr(d.license):d.license)||tr("待补充"))+("</dd><dt>"+tr("交付范围")+"</dt><dd>")+(d.scope==='full'?tr("全量"):tr("预览"))+tr(" · 声明 ")+fmt(d.claimed)+(tr(" 条")+"</dd></dl><h3>"+tr("系统实测")+"</h3><p class=\"sub\">")+esc(measurementSummary(r))+'</p>'+gapChart(r.counts,run.task)+("<h3>"+tr("人工核实记录")+"</h3><p class=\"sub break\">")+esc(d.review||tr("尚无人工核实记录。"))+'</p><div class="actions">'+reviewRowsLink(d)+buttonD(tr("查看原始记录"),'samples',id,'file','')+buttonD(r.status==='pass'?tr("导出可用样本"):tr("导出去重记录"),'export-rows',id,'download','')+buttonD(tr("定位问题"),'inspect',id,'search','')+(!archive?buttonD(tr("补充证据"),'evidence',id,'plus',''):'')+'</div></div>');}
function issues(){
 const d=ds.find(x=>x.key===issueKey), pairs=(d?[d]:ds).flatMap(d=>rBy(d.id).issues.filter(x=>!issueType||x.kind===issueType).map(x=>[d,x]));
 const pages=Math.max(1,Math.ceil(pairs.length/10));issuePage=Math.max(0,Math.min(issuePage,pages-1));
 const fs=("<div class=\"filters\"><select id=\"issue-key\" aria-label=\""+tr("筛选候选")+"\">")+option('',tr("全部候选"),issueKey)+ds.map(x=>option(x.key,x.key+' · '+x.name,issueKey)).join('')+("</select><select id=\"issue-type\" aria-label=\""+tr("问题类型")+"\">")+option('',tr("所有问题"),issueType)+Object.entries(kinds).map(([k,v])=>option(k,tr(v),issueType)).join('')+("</select><span class=\"sub\">"+tr("共 "))+fmt(pairs.length)+(tr(" 条")+"</span></div>");
 const risk=ds.filter(x=>rBy(x.id).excluded.overlap>0);const vt=ds.filter(x=>x.parent);
 const fix=risk.map(x=>'<div class="dec-row">'+mark(x.key)+'<div><b>'+esc(x.name)+' · v'+x.version+'</b><p>'+rBy(x.id).hitPrompts+tr(" 条重合指令，涉及 ")+rBy(x.id).excluded.overlap+(tr(" 条可用记录")+"</p></div>")+buttonD(tr("生成整改版本"),'fix',x.id,'audit','')+'</div>').join('');
 return supplierFeedbackPane(ds)+pane(tr("行级问题清单"),'issue',fs+(pairs.length?table([tr("候选"),tr("记录序号"),tr("问题类型"),tr("原始指令"),''],pairs.slice(issuePage*10,issuePage*10+10).map(([x,q])=>td(esc(x.key)+' · v'+x.version,'<span class="mono">#'+q.line+'</span>',esc(tr(kinds[q.kind])),'<div class="longtext">'+esc(x.rows[q.line-1].instruction||tr("（空）"))+'</div>',btn(tr("定位"),'row','','link',dataAttr(x.id)+' data-line="'+q.line+'"')))):empty(tr("此筛选下没有问题记录。")))+pager(issuePage,pages,'ipage'),btn(tr("导出脱敏问题 CSV"),'issuecsv','download'))+
 pane(tr("整改与复检"),'audit',(!archive&&fix?fix:'')+(vt.map(x=>{const old=state.versions[x.parent],v=delta(old,analyze(old,run.task),x,rBy(x.id));return '<div class="lineentry"><h3>'+esc(x.name)+' · v'+old.version+' → v'+x.version+("</h3><p class=\"sub\">"+tr("已修复 "))+v.fixed+tr(" 项，新增 ")+v.added+tr(" 项。可用样本变化 ")+sign(v.unique)+tr("，重合记录变化 ")+sign(v.overlap)+(tr("。")+"</p><p class=\"sub\">"+tr("各意图变化："))+Object.entries(v.cover).map(([k,n])=>esc(intent(k))+' '+sign(n)).join(tr("，"))+'</p></div>';}).join('')||(!fix||archive?empty(tr("当前运行没有复检版本。")):''))+("<p class=\"note\">"+tr("复检沿用当前运行标准。也可以在「导入数据」中将交付文件作为候选的新版本。")+"</p>"));
}
const sign=n=>n>0?'+'+n:String(n);
function pager(p,n,a){return '<div class="pager">'+btn(tr("上一页"),a,'','',('data-page="'+(p-1)+'" ')+(p===0?'disabled':''))+'<small>'+ (p+1)+' / '+n+'</small>'+btn(tr("下一页"),a,'','',('data-page="'+(p+1)+'" ')+(p>=n-1?'disabled':''))+'</div>';}
function currentReceipt(){return useSavedPrices ? appliedReceipt(ds,rs,mix,run,state.versions) : purchaseReceipt(ds,rs,mix,run.task,state.versions);}
function mixView(){const receipt=currentReceipt(),p=portfolio(mix,ds,rs,run.task),elig=rs.filter(r=>r.status==='pass');
 return solverPane(ds,rs,run,mix,state.versions,!!archive,tour==='sandbox')+pane(tr("组合中的候选"),'mix',("<p class=\"sub\">"+tr("按加入顺序计算新增唯一内容。再次点击可移除候选。")+"</p><div class=\"chips\" style=\"margin-top:12px\">")+(elig.map(r=>buttonD((mix.includes(r.id)?(mix.indexOf(r.id)+1)+' · ':'')+r.key+' '+dsBy(r.id).name,'mix-toggle',r.id,'','toggle '+(mix.includes(r.id)?'on':''))).join('')||empty(tr("当前没有合格候选。")))+'</div>'+(!archive?'<div class="mix-footer">'+btn(tr("推荐组合"),'recommend-mix','target')+btn(tr("保存组合到档案"),'save-mix','history','',''+(!mix.length?'disabled':''))+btn(tr('导出决策报告'),'report','download')+("<small>"+tr("保留当前顺序和补采依据。")+"</small></div>"):''))+'<div class="grid2">'+pane(tr("新增贡献"),'stack',p.steps.length?'<div class="flow">'+p.steps.map(x=>'<div class="dec-row">'+mark(x.key)+("<div><b>"+tr("新增 "))+fmt(x.added)+(tr(" 条唯一内容")+"</b><p>"+tr("与已选内容重复 "))+fmt(x.overlap)+(tr(" 条")+"</p><p>")+Object.entries(x.byIntent).map(([k,n])=>esc(intent(k))+' '+fmt(n)).join(' · ')+'</p></div></div>').join('')+("</div><p class=\"note\">"+tr("组合合计 "))+fmt(p.total)+(tr(" 条唯一内容。")+"</p>"):empty(tr("选择一个合格候选，开始计算组合。")))+pane(tr("可训练数据覆盖与补采缺口"),'target',gapChart(p.training.counts,run.task)+("<p class=\"note\">"+tr("仍需补采 "))+fmt(Object.values(p.training.gaps).reduce((a,b)=>a+b,0))+(tr(" 条目标意图记录。")+"</p>"),btn(tr("导出补采 CSV"),'gapcsv','download') + (mix.length ? btn(tr('导出组合与血缘'),'merged-export','download') : ''))+'</div>'+receiptPane(receipt,run,p.training)+syntheticPanel(ds,rs,mix,run.task)+trainingPanel(ds,rs,mix,run,receipt);}
function qaView(){return pane(tr("运行证据助手"),'chat',("<div class=\"callout\">"+tr("本地规则问答 · 回答引用本次运行中的候选版本、指标和记录。")+"</div>")+(modelAvailable?'<label class="checks" style="margin-top:12px"><input type="checkbox" id="model-mode" '+(modelEnabled?'checked':'')+(">"+tr("使用已配置的模型理解问题（发送问题及候选名称）")+"</label>"):'')+'<div class="chips" style="margin:15px 0">'+[tr("B 为什么没有入选？"),tr("推荐哪个候选？"),tr("还缺哪些意图？"),tr("C 的证据齐全吗？")].map((q,i)=>btn(q,'ask-example','','chip','data-i="'+i+'"')).join('')+("</div><form id=\"ask\" class=\"form\"><label class=\"field\">"+tr("查询本次运行")+"<input name=\"question\" placeholder=\""+tr("例如：查看 Batch-B #3，或查询 A 的评测重合记录")+"\" maxlength=\"300\" required></label><div>")+btn(tr("查询证据"),'submit-ask','search','primary')+'</div></form>'+qa.map(evidenceAnswer).map(x=>'<div class="qa"><h3>'+esc(x.q)+'</h3><p>'+esc(x.answer)+'</p><div class="actions">'+(x.id?buttonD(tr("查看候选证据"),'detail',x.id)+(rBy(x.id).excluded.overlap?btn(tr("定位重合记录"),'qa-overlap','','link',dataAttr(x.id)):''):(x.citations.length?'':actPage(tr("查看组合分析"),'mix')))+'<span class="runid">'+runName(run)+'</span></div>'+ (x.citations.length?'<div class="chips">'+x.citations.map(ref=>citationLink(dsBy(ref.id),ref.line)).join('')+'</div>':'')+'</div>').join(''));}
async function answer(q,exampleIndex=null){
 const n=run.n;
 let model=null,modelNote='';
 if(modelEnabled&&modelAvailable){try{const res=await fetch('./api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,candidates:ds.map(d=>({key:d.key,name:d.name}))})});if(!res.ok)throw Error();model=await res.json();modelNote='模型解析 · ';}catch{modelNote='模型不可用，已使用本地规则。';}}
 if(run.n!==n)return;
 const matched=rs.filter(r=>{
   if(norm(q).includes(norm(dsBy(r.id).name)))return true;
   const keyPattern=new RegExp('(?:^|[^a-z0-9])'+r.key+'(?:$|[^a-z0-9])','i');
   if(r.key!=='A')return keyPattern.test(q);
   return /(?:^|[^a-zA-Z0-9])A(?:$|[^a-zA-Z0-9])/.test(q)||/\bcandidate a\b/i.test(q)||q.trim()==='a';
 });
 const referenced=model?.keys?.length?model.keys.map(k=>rs.find(r=>r.key===k)).filter(Boolean):matched;
 const entry={q,exampleIndex,keys:referenced.map(r=>r.id),modelNote,modelIntent:model?.intent,selected:[...mix]};
 qa.unshift(entry);qa=qa.slice(0,20);view();
}
function evidenceAnswer(entry){
 const {q,exampleIndex,modelNote,selected}=entry;
 const model={intent:entry.modelIntent};
 const referenced=entry.keys.map(rBy);
 let r=referenced[0],a,id;
 const explicit=explicitRecords(q,ds);
 let citations=[];
 if(explicit.length){
   citations=explicit.filter(ref=>ref.available);
   a=explicit.map(ref=>{
     const d=dsBy(ref.id);
     const name=d.key+' · v'+d.version+' #'+ref.line;
     if(!ref.available)return name+tr('：该版本没有这条记录。');
     const flags=rBy(ref.id).issues.filter(i=>i.line===ref.line);
     return name+' · '+(flags.length?flags.map(i=>tr(kinds[i.kind])).join(tr('、')):tr('未发现验收问题'));
   }).join(tr('；'));
 } else if(referenced.length>1){id=r.id;a=referenced.map(x=>x.key+' · '+dsBy(x.id).name+tr("：")+tr(statuses[x.status])+tr("，可用 ")+fmt(x.valid.length)+tr(" 条，重合 ")+x.excluded.overlap+tr(" 条，覆盖得分 ")+x.score+' / 100'+(x.failures.length||x.unknown.length?tr("（")+[...x.failures,...x.unknown].join(tr("；"))+tr("）"):'')).join(tr("。"))+tr("。");}
 else if((model?.intent==='gaps'||/缺口|补采|还缺|组合|gap|still need|missing|shortfall|mix|coverage needs/i.test(q))&&!r){const p=portfolio(selected,ds,rs,run.task);a=tr("按当前组合 ")+(p.steps.map(s=>s.key).join(' + ')||tr("（空）"))+tr(" 按默认训练过滤规则计算，剩余缺口为 ")+Object.entries(p.training.gaps).map(([k,v])=>intent(k)+' '+v+tr(" 条")).join(tr("、"))+tr("。");}
 else if(r){
   id=r.id;
   const d=dsBy(id);
   const result=message('{dataset} 的结论为「{status}」。去重可用 {count} 条，覆盖得分 {score} / 100。',{
     dataset:d.key+' · '+d.name+' v'+d.version,status:tr(statuses[r.status]),count:fmt(r.valid.length),score:r.score
   });
   const reasons=[...r.failures,...r.unknown,...(r.deviations||[])].map(reason=>reason.replace(/[。.]$/u,'')).join(tr('；'));
   const overlap=message('评测重合：{prompts} 条不同指令，涉及 {records} 条记录。',{prompts:r.hitPrompts,records:r.excluded.overlap});
   a=[result,reasons?reasons+tr('。').trim():'',overlap].filter(Boolean).join(' ');
 }
 else if(model?.intent==='recommend'||/推荐|选择|合格|入选|recommend|eligible|select|best|qualif/i.test(q)){r=ordered(rs).find(x=>x.status==='pass');id=r?.id;a=r?tr("优先考虑 ")+r.key+' · '+dsBy(id).name+' v'+dsBy(id).version+tr("。该批次符合全部验收要求，覆盖得分 ")+r.score+tr(" / 100，在合格候选中排名第一。"):tr("当前没有批次符合全部验收要求。");}
 else{a=tr("这次查询未匹配到可核实的结论。可以指定候选名称或编号，或查询推荐顺序、组合缺口。");}
 if(!explicit.length)citations=supportingRecords(referenced.length?referenced:(id?[rBy(id)]:[]),q);
 return {q:exampleIndex===null?q:tr(examples[exampleIndex]),answer:tr(modelNote)+a,id,citations};}
function runs(){return pane(tr("运行历史"),'history',table([tr("运行"),tr("创建时间"),tr("变更"),tr("候选数"),''],[...state.runs].reverse().map(x=>td('<span class="runid">'+runName(x)+'</span>',esc(date(x.at)),esc(eventLabel(x.reason)),x.ids.length,btn(tr("打开快照"),'archive','','link','data-n="'+x.n+'"')))),btn(tr("导出当前报告"),'report','download'));}
let modelAvailable=false,modelEnabled=false;
let expCache=null;
let rowsCtx=null,pendingFile=null,importError='',reviewTarget=null;
const field=(l,el,h='')=>'<label class="field">'+esc(l)+el+(h?'<small>'+esc(h)+'</small>':'')+'</label>';
const input=(name,value,extra='')=>'<input name="'+name+'" value="'+esc(value)+'" '+extra+'>';
const sel=(name,opts,v)=>'<select name="'+name+'">'+opts.map(([k,l])=>option(k,l,v)).join('')+'</select>';
const formError='<div class="err" role="alert" id="form-error"></div>';
const end=txt=>formError+'<div class="end">'+btn(tr("取消"),'close')+'<button class="primary" type="submit">'+esc(txt)+'</button></div>';
function goalRow(k='',g=100,w=1,limits={}){return '<div class="goal-row">'+field(k?intent(k)+tr(" · 场景标识"):tr("场景标识"),input('goal-key',k,("required maxlength=\"60\" placeholder=\""+tr("例如 refund")+"\"")))+field(tr("目标样本数"),input('goal-n',g,'type="number" min="1" max="1000000" required'))+field(tr("权重"),input('goal-w',w,'type="number" min="0" max="100" required'))+btn(tr("移除"),'remove-goal','','flat')+complexityGoalFields(limits)+'</div>';}
function startingInventory() {
 const choices=[['',tr('从空库存开始')]];
 const baseline=run.task.procurement?.history;
 if(baseline)choices.push(['@previous',tr('沿用当前历史库')+' · '+baseline.rows.length]);
 for(const r of rs.filter(r=>r.status==='pass')){
   const d=dsBy(r.id);
   choices.push([d.id,d.name+' · v'+d.version+' · '+r.valid.length]);
 }
 return field(tr('本次采购的已有数据'),sel('opening-stock',choices,''),tr('已拥有的数据用于计算净新增数量和场景缺口。'));
}
function taskForm(t=run.task,creating=false){
 dialog(tr(creating?"新建采购任务":"任务需求与验收标准"),'<form class="form" id="task-form" data-creating="'+creating+'"><div class="actions">'+(creating?'':btn(tr('导出验收模板'),'gate-export','download'))+'<label class="field">'+tr('导入验收模板')+'<input type="file" id="gate-file" accept=".json,application/json"></label></div><p class="sub">'+tr('导出的是已保存的设置。导入 JSON 模板后，点击“保存并重新评估”即可应用。')+'</p>'+field(tr("任务名称"),input('name',t.name,'required maxlength="100"'))+'<div class="twocol">'+field(tr("任务类型"),sel('mode',[['selection',tr("训练数据选型")],['acceptance',tr("交付验收")]],t.mode))+field(tr("目标语言"),sel('lang',[['en',tr("英语 · en")],['zh',tr("中文 · zh")],['any',tr("不限语言")]],t.language))+("</div><h3>"+tr("必须满足的验收要求")+"</h3><div class=\"twocol\">")+field(tr("至少需要多少条可用样本"),input('minRows',t.minRows,'type="number" min="1" max="1000000" required'))+field(tr("最多允许多少条样本与评测题重合"),input('maxOverlap',t.maxOverlap,'type="number" min="0" max="100000" required'))+field(tr('最多允许多少条样本含敏感信息'),input('maxPiiRows',t.maxPiiRows??'','type="number" min="0" max="1000000"'),tr('留空时只提示风险。填 0 时，只要有一条样本含敏感信息，该批次就无法通过验收。'))+'</div><label class="checks"><input type="checkbox" name="full" '+(t.full?'checked':'')+(">"+tr("供应商须交付完整数据")+"</label><label class=\"checks\"><input type=\"checkbox\" name=\"license\" ")+(t.license?'checked':'')+(">"+tr("供应商须说明数据来源及授权情况")+"</label>")+field(tr("用于比对的评测题（每行一题）"),'<textarea rows="4" name="bench" maxlength="200000">'+esc(t.benchmarks.join('\n'))+'</textarea>',tr("系统统一文本格式后，逐条比对完整题目。未填写评测题时，此项标记为“待核实”。"))+("<h3>"+tr("场景目标与排序权重")+"</h3><p class=\"sub\">"+tr("为每个场景填写需要的样本数。权重越高，该场景的达标情况对批次排名影响越大。")+"</p>")+'<div id="goals" class="form">'+Object.keys(t.goals).map(k=>goalRow(k,t.goals[k],t.weights[k],t.complexityMin?.[k])).join('')+'</div><div>'+btn(tr("添加场景"),'add-goal','plus')+'</div>'+(creating?startingInventory():'')+supplierRiskNotice(state,run.n)+end(tr(creating?"创建采购任务":"保存并重新评估"))+'</form>');}
function nextVersion(d,changes){const {lineage,...base}=d;return {...base,...changes,id:crypto.randomUUID(),parent:d.id,version:d.version+1};}
function replaceId(d,v){return run.ids.map(id=>id===d.id?v.id:id);}
function evidenceForm(id){const d=dsBy(id);dialog(tr("补充证据 · ")+d.name,'<form class="form" id="evidence-form" '+dataAttr(id)+'>'+field(tr("来源声明"),input('source',d.source,'required maxlength="300"'))+field(tr("授权说明"),input('license',d.license,'maxlength="500"'))+field(tr("人工核实记录"),("<textarea name=\"review\" rows=\"4\" maxlength=\"2000\" required placeholder=\""+tr("填写核实人、材料编号与核实结论")+"\">")+esc(d.review)+'</textarea>')+("<p class=\"sub\">"+tr("保存为新版本。更换交付范围需要重新导入文件。")+"</p>")+end(tr("保存证据并复检"))+'</form>');}
function fixForm(id){
 const d=dsBy(id),rows=cleanRows(d,run.task),v=nextVersion(d,{rows,claimed:rows.length,note:'移除评测重合指令',review:d.review}),r=analyze(v,run.task),diff=delta(d,rBy(id),v,r);
 dialog(tr("生成整改版本 · ")+d.name,("<div class=\"form\"><div class=\"callout\">"+tr("将移除 "))+(d.rows.length-rows.length)+tr(" 条命中评测指令的原始记录，并保存为 v")+v.version+(tr("。原始交付可在运行档案中查看。")+"</div>")+table([tr("复检指标"),tr("当前"),tr("整改后")],[td(tr("批内去重后"),fmt(rBy(id).valid.length),fmt(r.valid.length)),td(tr("重合记录"),rBy(id).excluded.overlap,r.excluded.overlap),td(tr("决策"),badge(rBy(id).status,run.task.mode),badge(r.status,run.task.mode))])+("<p class=\"sub\">"+tr("覆盖变化："))+Object.entries(diff.cover).map(([k,n])=>esc(intent(k))+' '+sign(n)).join(tr("，"))+'</p><div class="end">'+btn(tr("取消"),'close')+buttonD(tr("保存并复检"),'apply-fix',id,'check','primary')+'</div></div>');
}
function samples(id){const d=dsBy(id);rowsCtx={title:d.name+tr(" · 原始记录"),list:d.rows.map((_,i)=>[d,i]),page:0};rowsDialog();}
function stage(i){
 const list=[];for(const d of ds){const m=rBy(d.id),excluded=new Set(m.issues.filter(q=>(i===1&&q.kind==='field')||(i===2&&q.kind==='language')||(i===3&&q.kind==='duplicate')).map(q=>q.line-1));
    d.rows.forEach((_,j)=>{if(i===0||excluded.has(j))list.push([d,j]);});}
 rowsCtx={title:i===0?tr("交付记录"):tr(stageNames[i])+tr(" · 本阶段剔除记录"),list,page:0};rowsDialog();}
function rowsDialog(){const {title,list,page}=rowsCtx;dialog(title,("<p class=\"sub\">"+tr("共 "))+fmt(list.length)+(tr(" 条 · 序号为文件内的逻辑记录编号。")+"</p>")+(list.length?table([tr("候选"),tr("序号"),tr("原始指令"),''],list.slice(page*10,page*10+10).map(([d,i])=>td(esc(d.key),i+1,'<div class="longtext">'+esc(d.rows[i].instruction||tr("（空）"))+'</div>',btn(tr("查看"),'row','','link',dataAttr(d.id)+' data-line="'+(i+1)+'" data-back="1"')))):empty(tr("本阶段没有剔除记录。")))+pager(page,Math.max(1,Math.ceil(list.length/10)),'spage'));}
function rowDialog(id,line,back){reviewTarget={id,line};const d=dsBy(id),r=d.rows[line-1],m=rBy(id);const evidence=m.issues.filter(q=>q.line===line);
 dialog(d.key+' · v'+d.version+tr(" / 记录 #")+line,("<div class=\"form\"><dl class=\"kv\"><dt>"+tr("记录 ID")+"</dt><dd class=\"mono\">")+esc(r.id||tr("未提供，按记录序号定位"))+("</dd><dt>"+tr("意图 / 语言")+"</dt><dd>")+esc(intent(r.intent))+' / '+esc(r.language||tr("未知"))+'</dd></dl>'+intentEvidence(r,run.task.goals,!!archive)+[[tr("原始指令"),r.instruction],[tr("上下文"),r.context],[tr("回答"),r.response]].map(([l,v])=>'<section><h3>'+l+'</h3><p class="code">'+esc(v||tr("（空）"))+'</p></section>').join('')+'<div class="callout">'+(evidence.length?evidence.map(q=>esc(tr(kinds[q.kind])+' · '+q.detail)).join('<br>'):tr("已通过字段、语言和内容去重检查。"))+'</div>'+(back?btn(tr("返回记录列表"),'sample-back'):'')+'</div>');}
function importForm(){pendingFile=null;importError='';dialog(tr("导入交付数据"),'<form id="import-form" class="form"><div class="upload">'+icon('upload')+("<strong>"+tr("选择本地交付文件")+"</strong><small>"+tr("支持 CSV、JSON、JSONL · 最大 12 MB / 50,000 条")+"</small><input id=\"file\" type=\"file\" accept=\".csv,.json,.jsonl,.ndjson\" required aria-label=\""+tr("选择数据文件")+"\"></div><div id=\"mapping\"></div>")+field(tr("导入方式"),sel('target',[['',tr("添加新候选")],...ds.map(d=>[d.id,tr("作为 ")+d.key+' · '+d.name+tr(" 的新版本")])],''))+field(tr("候选名称"),input('name','',("required maxlength=\"60\" placeholder=\""+tr("例如：十一月客服交付")+"\"")))+'<div class="twocol">'+field(tr("交付范围"),sel('scope',[['full',tr("全量文件")],['preview',tr("预览样本")]],'full'))+field(tr("来源声明行数"),input('claimed','',("type=\"number\" min=\"0\" max=\"100000000\" placeholder=\""+tr("默认使用文件条数")+"\"")))+'</div>'+supplierInput()+field(tr("数据来源"),input('source','',("required maxlength=\"300\" placeholder=\""+tr("供应方、项目名或来源地址")+"\"")))+field(tr("授权说明"),input('license','',("maxlength=\"500\" placeholder=\""+tr("可留空，将标记证据缺失")+"\"")))+field(tr("无语言字段时的声明"),sel('defaultLang',[['',tr("未知")],['en',tr("英语 · en")],['zh',tr("中文 · zh")]],''),tr("使用文件自带的语言标签优先。"))+intentControls(storageLabel==='本机 SQLite')+end(tr("导入并运行检查"))+'</form>');}
function mappedImportRows(form,records){
 const mapping=Object.fromEntries(['instruction','response','intent','language','context','complexity'].map(k=>[k,form.elements['map-'+k]?.value||'']));
 return mapRows(records,mapping,form.elements.defaultLang.value,true);
}
async function readImport(f){const target=$('#mapping');pendingFile=null;importError='';target.innerHTML='';
 if(!f)return;
 try{if(f.size>12*1024*1024)throw Error(tr("文件超过 12 MB"));const rows=parseFile(await f.text(),f.name);if(!target.isConnected||$('#file')?.files[0]!==f)return;pendingFile=rows;
  const form=$('#import-form');if(!form.elements.name.value)form.elements.name.value=f.name.replace(/\.[^.]+$/,'').slice(0,60);
  const keys=[...new Set(rows.slice(0,100).flatMap(Object.keys))].slice(0,200),opts=[['',tr("自动匹配")],...keys.map(k=>[k,k])];
  target.innerHTML=("<div class=\"callout\">"+tr("已读取 "))+fmt(rows.length)+(tr(" 条记录。支持常见问答字段及 ChatML、ShareGPT、Alpaca。")+"</div><details style=\"margin-top:12px\"><summary>"+tr("自定义字段映射")+"</summary><div class=\"twocol\" style=\"margin-top:10px\">")+Object.entries({instruction:tr("指令"),context:tr("上下文"),response:tr("回答"),intent:tr("意图"),language:tr("语言"),complexity:tr("复杂度")}).map(([k,l])=>field(l,sel('map-'+k,opts,''))).join('')+'</div></details>';$('#form-error').textContent='';
 }catch(e){if(!target.isConnected||$('#file')?.files[0]!==f)return;importError=e.message;$('#form-error').textContent=e.message;}
}
async function experimentsDialog(){
 if(!expCache){const res=await fetch('./data/experiment.json');if(!res.ok)throw Error(tr("实验结果读取失败"));expCache=await res.json();}
 const x=expCache,n=x.nearDuplicate;
 const models={lexical:tr("词项检索"),hybrid:tr("词项 + 同义词扩展"),quality_rerank:tr("混合检索 + 质量重排")};
 const hit=v=>Math.round(v*100)+'%';
 const misses=x.ranking.quality_rerank.queries.filter(q=>q.rank!==1);
 dialog(tr("离线检索与近重复实验"),("<div class=\"form\"><p class=\"sub\">"+tr("固定合成评测集 · "))+x.queryCount+tr(" 个留出查询、")+n.pairs.length+(tr(" 对标注指令。可在源码中复跑。")+"</p>")+table([tr("检索策略"),tr("首位命中率"),tr("平均倒数排名")],Object.entries(x.ranking).map(([k,v])=>td(models[k],hit(v.top1),v.mrr)))+("<h3>"+tr("未排到首位的查询")+"</h3>")+misses.map(q=>'<p class="code">'+esc(q.query)+tr(" · 目标 ")+esc(q.target)+tr(" · 首位 ")+esc(q.top||tr("无匹配"))+'</p>').join('')+("<h3>"+tr("近重复检测")+"</h3><p class=\"sub\">"+tr("字符序列相似度阈值 "))+n.threshold+tr("，精确率 ")+hit(n.precision)+tr("，召回率 ")+hit(n.recall)+(tr("。此实验仅提示人工复核。")+"</p>")+table([tr("句对"),tr("实测"),tr("标注")],n.pairs.filter(p=>p.predicted!==p.truth).map(p=>td(esc(p.left)+'<br>'+esc(p.right),p.predicted?tr("近重复"):tr("不同"),p.truth?tr("近重复"):tr("不同"))))+'</div>');
}
const examples=["B 为什么没有入选？","推荐哪个候选？","还缺哪些意图？","C 的证据齐全吗？"];
function reportDialog(){const summary=decisionSummary(run,ds,rs,currentReceipt());dialog(tr("导出决策报告"),'<div class="form"><div class="callout">'+summary.map(line=>'<p>'+esc(line)+'</p>').join('')+'</div><p class="sub">'+runName(run)+' · '+esc(taskLabel(run.task))+' · '+ds.length+(tr(" 个候选。报告包含验收标准、版本、问题行号与组合结算，省略历史库样本和评测题原文。")+"</p><div class=\"actions\">")+btn(tr("Markdown 报告"),'md','file','primary')+btn(tr("JSON 决策证据"),'json','download')+'</div></div>');}
function getReport(){
 const purchase=currentReceipt(),applied=portfolio(mix,ds,rs,run.task);
 applied.training=pricedForecast(applied.training,purchase);
 return {...report(run.task,ds,rs),run:runName(run),time:run.at,reason:eventLabel(run.reason),purchase,portfolio:applied};
}
function mdReport(){const rpt=getReport(),t=run.task,lines=['# '+taskLabel(t)+tr(" · 决策报告"),'',rpt.run+' · '+date(run.at),'',tr("## 验收标准"),'', tr("模式：")+(t.mode==='selection'?tr("选型"):tr("验收"))+tr("；语言：")+t.language+tr("；最低可用样本：")+t.minRows+tr("；重合上限：")+t.maxOverlap+(t.maxPiiRows == null ? '' : ' · '+tr('最多允许多少条样本含敏感信息')+' '+t.maxPiiRows)+tr("；全量要求：")+(t.full?tr("是"):tr("否"))+tr("；授权要求：")+(t.license?tr("是"):tr("否"))+tr("。"),'', tr("指定评测指令 ")+t.benchmarks.length+tr(" 条。覆盖目标与权重：")+Object.entries(t.goals).map(([k,v])=>intent(k)+' '+v+tr("（权重 ")+t.weights[k]+tr("）")).join(tr("、"))+tr("。"),''];
 for(const c of rpt.candidates){lines.push('## '+c.key+' · '+c.name+' v'+c.version,'',tr(statuses[c.status])+tr(" · 覆盖得分 ")+c.score+'/100','', tr("来源声明：")+(ds.find(d=>d.key===c.key)?.synthetic?tr(c.source):c.source)+tr("；范围：")+c.scope+tr("；声明 ")+c.claimed+tr(" 条；授权：")+((ds.find(d=>d.key===c.key)?.synthetic?tr(c.license):c.license)||tr("待补充"))+tr("。"),tr("系统实测：")+c.stages.map((v,i)=>tr(stageNames[i])+' '+v).join(' → ')+tr("。重合指令 ")+c.hitPrompts+tr(" 条，涉及 ")+c.excluded.overlap+tr(" 条可用记录。"),tr("判断依据：")+([...c.failures,...c.unknown].join(tr("。"))||tr("符合当前验收要求"))+tr("。"),tr("人工核实：")+(c.review||tr("未提供"))+tr("。"),'');}
 lines.push(tr("## 当前组合与补采"),'',...receiptLines(rpt.purchase),forecastLine(rpt.portfolio.training,rpt.purchase),'',rpt.portfolio.steps.map(s=>s.key+tr(" 新增 ")+s.added+tr(" 条，跨候选重复 ")+s.overlap+tr(" 条")).join(tr("；"))||tr("尚未选择组合"),'',Object.entries(rpt.portfolio.training.gaps).map(([k,v])=>intent(k)+tr(" 缺 ")+v+tr(" 条")).join(tr("、"))+tr("。"));return lines.join('\n');}
function highlightTour(target,focus=target){
 if(!target)return;
 document.querySelectorAll('.tour-highlight').forEach(el=>el.classList.remove('tour-highlight'));
 target.classList.add('tour-highlight');
 if(focus){if(!focus.matches('button,input,select,a,[tabindex]'))focus.tabIndex=-1;focus.focus({preventScroll:true});}
 target.scrollIntoView({block:'center',inline:'nearest'});
}
async function enterTour(){
 const b=ds.find(d=>d.key==='B');
 if(tour==='pricing' && route()==='procurement'){
   const editor=[...document.querySelectorAll('[data-p-id]')].find(el=>el.dataset.pId===b.id);
   highlightTour(editor,editor?.querySelector('[data-p-mode]'));
 } else if(tour==='evidence' && route()==='qa'){
   const hit=rBy(b.id).issues.find(issue=>issue.kind==='pii');
   if(!hit)return;
   await answer('Batch-B #'+hit.line);
   const citation=document.querySelector('.qa [data-act="record-evidence"]');
   citation?.click();
   if(modal.open)highlightTour(modal.querySelector('.evidence-body'),modal.querySelector('header button'));
 } else if(tour==='sandbox' && route()==='mix'){
   highlightTour(document.querySelector('.sandbox-controls'),document.getElementById('solver-slider'));
 }
}
function go(p){close();menu=false;if(route()!==p)location.hash=p;else render();}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-act]');if(!b)return;const a=b.dataset.act,id=b.dataset.id,d=id?dsBy(id):null;
 try{switch(a){
 case 'set-language':{
   if(language()===b.dataset.value)break;
   const draft=$('#ask input')?.value;
   setPreference('language',b.dataset.value);compute();render();
   if(draft&&$('#ask input'))$('#ask input').value=draft;
   $('#toast').textContent='';document.querySelector('[data-act="set-language"][aria-pressed="true"]')?.focus();break;
 }
 case 'toggle-theme':{
   setPreference('theme',document.documentElement.dataset.theme==='dark'?'light':'dark');
   b.outerHTML=themeControl();
   document.querySelector('.theme-control').focus();break;
 }
 case 'supplier-feedback':if(d)await downloadSupplierFeedback(d,run);break;
 case 'record-evidence':{
   const line=Number(b.dataset.line);
   if(d && Number.isSafeInteger(line) && d.rows[line-1]){
     dialog(d.key+' · v'+d.version+' #'+line,recordEvidence(d,line,rBy(id),run.task,state.versions),true);
     modal.querySelector('.modalbody').scrollTop=0;
   }
   break;
 }
 case 'new-task':{
   if(!archive)taskForm({...run.task,name:'',procurement:undefined},true);
   break;
 }
 case 'gate-export':{const {procurement,...gate}=run.task;download('quality-gate.json',JSON.stringify(gate,null,2),'application/json');break;}
 case 'merged-export':exportMerged();break;
 case 'classify-example':{
   const form=b.form;
   b.disabled=true;
   try {
     const response=await fetch('./data/unlabeled-sample.json');
     if(!response.ok)throw Error(tr('示例文件读取失败'));
     const sample=mapRows(await response.json(),{},'en',true);
     const preview=await classifyMapped(sample,run.task,form);
     if(form.isConnected)form.querySelector('#classify-preview').innerHTML='<h3>'+tr('样例预览')+'</h3>'+previewTable(preview);
   } finally { b.disabled=false; }
   break;
 }
 case 'classify-preview':{
   const f=b.form;
   if(!pendingFile)throw Error(tr('请先选择并读取交付文件'));
   const rows=mappedImportRows(f,pendingFile.slice(0,20)), file=pendingFile;
   b.disabled=true;
   try {
     const preview=await classifyMapped(rows,run.task,f);
     if(f.isConnected && file===pendingFile)f.querySelector('#classify-preview').innerHTML=previewTable(preview);
   } finally { b.disabled=false; }
   break;
 }
 case 'review-intents':{
   rowsCtx={title:d.name+' · '+tr('待核实'),list:d.rows.flatMap((r,i)=>r.intent==='__review__'?[[d,i]]:[]),page:0};
   rowsDialog();break;
 }
 case 'resolve-intent':{
   if(archive||!reviewTarget)break;
   const old=dsBy(reviewTarget.id),line=reviewTarget.line,assigned=$('#review-intent')?.value;
   const row=old?.rows[line-1];
   if(row?.intent!=='__review__'||!Object.hasOwn(run.task.goals,assigned))break;
   const rows=old.rows.slice();
   rows[line-1]={...row,intent:assigned,classification:{...row.classification,reviewed_intent:assigned}};
   const version=nextVersion(old,{rows,lineage:{parent:old.id,ruleVersion:'intent-review-v1',changes:[{line,action:'label',before:row.intent,after:assigned}]}});
   await commit(run.task,replaceId(old,version),'整改复检 '+old.key+' v'+version.version,version);
   break;
 }
 case 'inspect-quality':if(d){inspectQualityBatch(d.id);go('quality');}break;
 case 'open-procurement-demo':await openProcurementDemo();break;
 case 'add-goal':$('#goals').insertAdjacentHTML('beforeend',goalRow());break;case 'remove-goal':b.closest('.goal-row').remove();break;case 'experiments':await experimentsDialog();break;
 case 'choose-strategy':{
   const input=$('#solver-mode');
   input.value=b.dataset.mode;updateSandbox(input);
   document.querySelector('.strategy-card[aria-pressed="true"]')?.focus({preventScroll:true});break;
 }
 case 'next-budget':{
   const input=$('#solver-budget');
   input.value=b.dataset.budget;updateSandbox(input);input.focus({preventScroll:true});break;
 }
 case 'tour-export':{
   if(!tour || route()!=='mix')break;
   useSavedPrices=false;mix=proposedMix()||[];view();
   const selector=$('[data-training-format]');
   selector.value='ChatML';selector.dispatchEvent(new Event('input',{bubbles:true}));
   highlightTour($('[data-training-panel]'),$('[data-download-training]'));
   break;
 }
 case 'use-solver':{const ids=proposedMix();if(ids&&!archive){useSavedPrices=false;mix=ids;view();}break;}
 case 'recommend-mix':useSavedPrices=false;mix=recommend(ds,rs,run.task);view();toast(tr("已按加权缺口计算推荐顺序，可保存到档案"));break;case 'save-mix':if(!archive&&mix.length)await commit(run.task,run.ids,'保存组合 '+mix.map(id=>dsBy(id).key).join(' + '),null,[...mix]);break;
 case 'export-rows':{const r=rBy(id);download(d.key+'-v'+d.version+'-'+r.status+'-deduplicated.jsonl',r.valid.map(i=>JSON.stringify(d.rows[i])).join('\n')+'\n','application/x-ndjson');break;}
 case 'reload':location.reload();break;case 'close':close();break;case 'menu':menu=!menu;render();break;case 'latest':archive=null;compute();go('overview');break;
 case 'task':if(!archive)taskForm();break;case 'import':if(!archive)importForm();break;case 'detail':detail(id);break;case 'evidence':if(!archive)evidenceForm(id);break;case 'samples':samples(id);break;
 case 'sample-back':rowsDialog();break;case 'stage':stage(Number(b.dataset.stage));break;case 'spage':rowsCtx.page=+b.dataset.page;rowsDialog();break;case 'row':rowDialog(id,+b.dataset.line,b.dataset.back);break;
 case 'qa-overlap':issueKey=d.key;issueType='overlap';issuePage=0;go('issues');break;case 'inspect':issueKey=d.key;issueType='';issuePage=0;go('issues');break;case 'ipage':issuePage=+b.dataset.page;view();break;
 case 'fix':if(!archive)fixForm(id);break;case 'apply-fix':{if(archive)break;const rows=cleanRows(d,run.task);const v=nextVersion(d,{rows,claimed:d.scope==='full'?rows.length:d.claimed,note:'移除评测重合指令'});await commit(run.task,replaceId(d,v),'整改复检 '+d.key+' v'+v.version,v);break;}
 case 'mix-toggle':useSavedPrices=false;mix=mix.includes(id)?mix.filter(i=>i!==id):[...mix,id];view();break;
 case 'archive':archive=+b.dataset.n;compute();go('overview');break;case 'report':reportDialog();break;
 case 'md':download(runName(run)+tr("-决策报告.md"),mdReport());close();break;case 'json':download(runName(run)+tr("-证据.json"),JSON.stringify(getReport(),null,2),'application/json');close();break;
 case 'gapcsv':{const p=portfolio(mix,ds,rs,run.task);download(runName(run)+tr("-补采需求.csv"),csv([[tr("运行"),tr("组合"),tr("意图"),tr("覆盖目标"),tr("可训练量"),tr("仍需补采")],...Object.entries(p.training.gaps).map(([k,n])=>[runName(run),p.steps.map(x=>x.key).join('+'),k,run.task.goals[k],p.training.counts[k]||0,n])]),'text/csv;charset=utf-8');break;}
 case 'issuecsv':download(runName(run)+tr("-问题清单.csv"),issueCSV(ds,rs,run.task,issueKey,issueType),'text/csv;charset=utf-8');break;
 case 'submit-ask':$('#ask').requestSubmit();break;case 'ask-example':answer(tr(examples[+b.dataset.i]),+b.dataset.i);break;
 }}catch(err){if($('#form-error'))$('#form-error').textContent=err.message;else toast(err.message);}
});
document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;$('#compare-table').innerHTML=filteredTable();}});
document.addEventListener('change',e=>{const x=e.target;
 if(x.matches('[data-synthetic-limit]')) {updateThreshold(x);view();return;}if(x.id==='model-mode'){modelEnabled=x.checked;return;}if(x.id==='file'){readImport(x.files[0]);return;}
 if(x.name==='target'&&x.closest('#import-form')){const d=dsBy(x.value);if(d){const f=x.form.elements;f.name.value=d.name;f.supplier.value=supplierName(d);f.source.value=d.source;f.license.value=d.license;f.scope.value=d.scope;}return;}
 if(x.id==='status-filter'){statusFilter=x.value;view();}if(x.id==='issue-key'){issueKey=x.value;issuePage=0;view();}if(x.id==='issue-type'){issueType=x.value;issuePage=0;view();}});
document.addEventListener('submit',async e=>{const f=e.target;if(!['ask','task-form','import-form','evidence-form'].includes(f.id))return;e.preventDefault();const v=new FormData(f),s=k=>String(v.get(k)??'').trim();
 try{if(f.id==='ask'){if(s('question'))answer(s('question'));return;}if(archive)return;
 if(f.id==='task-form'){const t=structuredClone(run.task);t.name=s('name');if(!t.name)throw Error(tr("请填写任务名称"));t.mode=s('mode');t.language=s('lang');t.minRows=Number(s('minRows'));t.maxOverlap=Number(s('maxOverlap'));if(s('maxPiiRows')==='')delete t.maxPiiRows;else t.maxPiiRows=Number(s('maxPiiRows'));t.full=v.has('full');t.license=v.has('license');t.benchmarks=[...new Set(s('bench').split(/\r?\n/).map(v=>v.trim()).filter(Boolean))];t.goals=Object.create(null);t.weights=Object.create(null);for(const row of f.querySelectorAll('.goal-row')){const k=norm(row.querySelector('[name=goal-key]').value);if(!k||k==='__review__'||Object.hasOwn(t.goals,k))throw Error(tr("场景标识不能为空或重复"));t.goals[k]=Number(row.querySelector('[name=goal-n]').value);t.weights[k]=Number(row.querySelector('[name=goal-w]').value);}if(!Object.values(t.weights).some(x=>x>0))throw Error(tr("至少一个意图权重应大于零"));const floors=readComplexityGoals(f);if(Object.keys(floors).length)t.complexityMin=floors;else delete t.complexityMin;if(f.dataset.creating==='true'){
   delete t.procurement;
   const stock=s('opening-stock');
   if(stock==='@previous' && run.task.procurement?.history)t.procurement={history:run.task.procurement.history};
   else if(stock){
     const previous=dsBy(stock),result=rBy(stock);
     if(!previous || result?.status!=='pass')throw Error(tr('请选择已通过验收的版本。'));
     t.procurement={history:{id:previous.id,name:previous.name,version:previous.version,
       rows:result.valid.map(i=>previous.rows[i]),sourceLines:result.valid.map(i=>i+1)}};
   }
   await commit(t,[],'新建采购任务');
 }else await commit(t,run.ids,'更新任务并重新评估');}
 if(f.id==='evidence-form'){const d=dsBy(f.dataset.id);if(!s('review')||!s('source'))throw Error(tr("请填写来源和核实记录"));const x=nextVersion(d,{source:s('source'),license:s('license'),review:s('review'),note:'补充证据'});await commit(run.task,replaceId(d,x),'补充 '+d.key+' 的证据',x);}
 if(f.id==='import-form'){
   if(!pendingFile)throw Error(importError||tr("请先选择并读取交付文件"));if(!s('name')||!s('source'))throw Error(tr("请填写候选名称和来源"));
   if(f.dataset.classifying)return;
   const requestedFile=pendingFile, requestedRun=run.n;
   f.dataset.classifying='1';
   const submit=f.querySelector('[type=submit]');
   submit.disabled=true;
   let rows;
   try { rows=await classifyMapped(mappedImportRows(f,requestedFile),run.task,f); }
   finally {delete f.dataset.classifying;submit.disabled=false;}
   if(!f.isConnected || !modal.open || pendingFile!==requestedFile || run.n!==requestedRun)return;
   if(!rows.some(r=>r.instruction||r.response))throw Error(tr("没有识别出指令或回答，请检查自定义字段映射。"));
   const old=dsBy(s('target'));let key=old?.key;if(!key){let n=ds.length+1;key=n<27?String.fromCharCode(64+n):'X'+n;}
   const claimed=s('claimed')?Number(s('claimed')):rows.length;if(s('scope')==='preview'&&claimed<rows.length)throw Error(tr("预览的声明总量不能小于已交付记录数"));
   const data={key,name:s('name'),supplier:s('supplier')||old?.supplier||'',source:s('source'),license:s('license'),scope:s('scope'),review:'',claimed,rows,synthetic:false,note:'导入交付文件'};
   const x=old?nextVersion(old,data):{...data,id:crypto.randomUUID(),version:1,parent:null};
   await commit(run.task,old?replaceId(old,x):[...run.ids,x.id],old?'交付复检 '+key+' v'+x.version:'导入新候选 '+key,x);
 }}catch(err){if($('#form-error'))$('#form-error').textContent=err.message;else toast(err.message);}
});
document.addEventListener('change', async event => {
  const input = event.target;
  if (input.id !== 'gate-file' || !input.files[0]) return;
  const form = input.form;
  try {
    if (input.files[0].size > 2 * 1024 * 1024) throw Error(tr('模板文件太大，请选择不超过 2 MiB 的 JSON 文件。'));
    const task = parseGate(await input.files[0].text());
    if (form.isConnected && modal.open && !archive) taskForm(task,form.dataset.creating==='true');
  } catch (error) {
    if (form.isConnected) form.querySelector('[role="alert"]').textContent = error.message;
  }
});
document.addEventListener('quality-clean', async event => {
  const {id,runNumber,rows,changes,ruleVersion} = event.detail;
  const source = dsBy(id);
  if (archive || busy || !source || run.n !== runNumber || !changes.length) return;
  const version = nextVersion(source,{
    rows, claimed:source.scope === 'full' ? rows.length : source.claimed,
    note:'深度清洗', lineage:{parent:source.id,ruleVersion,changes}
  });
  try { await commit(run.task,replaceId(source,version),'整改复检 '+source.key+' v'+version.version,version); }
  catch { /* commit reports failed writes in the workspace. */ }
});
function exportMerged() {
  const merged = mixLineage(ds,rs,mix,run.task,true);
  const snapshot = {run:run.n,ruleVersion:'mix/2.0',selection:[...mix],task:run.task,purchase:currentReceipt(),syntheticWarningPercent:synthThreshold(),...merged};
  download(runName(run)+'-merged.json',JSON.stringify(snapshot,null,2),'application/json');
}
document.addEventListener('mix-vectors-ready',()=>{
 const target=document.getElementById('mix-expansion');
 if(state && target && route()==='mix')target.innerHTML=semanticTable(ds,rs,run.task,mix);
});
document.addEventListener('input',event=>{
  if(event.target.matches('#solver-slider,#solver-budget,#solver-rectified,#solver-preclean,#solver-mode')) updateSandbox(event.target);
});
window.addEventListener('hashchange',()=>{menu=false;close();if(state)render();window.scrollTo(0,0);});
start();
