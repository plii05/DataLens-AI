import {changeJudge, isDirect, judgeControls, preparePlan, runPlan} from './judge-panel.js';
import {forecastPanel} from './provenance.js';
import {calibrationPanel,calibrate,exampleSet,validateGold} from './calibration.js';
import {validateReport, renderReport} from './model-report.js';
import {language} from './locale.js';
import {portfolio} from './engine.js';
import {download, empty, esc, intent, pane, table, td} from './ui.js';

const t = (zh, en) => language() === 'en' ? en : zh;
let active = null;

function operationState(ctx) {
  if (ctx.archived) return t('历史快照仅供查看。', 'This is a read-only historical snapshot.');
  if (!ctx.local) return '';
  if (ctx.status === null) return t('正在检查本机模型配置…', 'Checking local model settings…');
  if (!ctx.status.available) return t('请配置 DATALENS_MODEL_URL 为回环地址，并设置 DATALENS_MODEL 后重启本机服务。', 'Set DATALENS_MODEL_URL to a loopback chat endpoint and set DATALENS_MODEL, then restart the local service.');
  return t('当前本机模型', 'Current local model') + ' · ' + ctx.status.model;
}

const dimensions = {
  instruction_following: ['指令遵循', 'Instruction following'],
  factual_accuracy: ['事实准确性', 'Factual accuracy'],
  logical_coherence: ['逻辑连贯性', 'Logical coherence'],
  response_depth: ['回答完整性', 'Response depth']
};

function results(ctx) {
  if (!ctx.result) return '';
  if (ctx.op === 'judge') {
    const records = ctx.result.records.map(({row, ratings, raw_scores, stratum, verbosity}) => {
      const dataset = ctx.ds.find(d => d.id === row.dataset);
      const detail = Object.entries(dimensions).map(([key, labels]) => td(
        esc(t(...labels)), esc(raw_scores?.[key] ?? '—'), esc(ratings[key].score ?? t('待核实', 'Unverified')), esc(ratings[key].reason)
      ));
      return '<h3>' + esc(dataset?.name || row.dataset) + ' · #' + esc(row.line) + '</h3>' +
        '<p>'+esc(stratum?.intent)+' · '+esc(stratum?.token_bin)+' tokens · '+t('冗余扣分','Redundancy deduction')+' '+esc(verbosity?.deduction)+'</p>'+table([t('评审维度', 'Criterion'), t('原始分','Raw'),t('校正分 / 5', 'Adjusted / 5'), t('模型理由', 'Model rationale')], detail);
    }).join('');
    return pane(t('抽样评审结果', 'Sample reviews'), 'file', records ? '<div class="actions"><button data-model="judge-export">'+t('导出裁判评分','Export judge ratings')+'</button><button data-model="gold-blank">'+t('导出盲评表','Export blinded rating sheet')+'</button></div>'+records : empty(t('没有可评审记录。', 'No records to review.')));
  }
  const items = ctx.result.drafts.map(row => td(esc(intent(row.intent)), esc(row.instruction), esc(row.response)));
  return pane(t('待人工复核的合成草稿', 'Synthetic drafts for review'), 'file', items.length ?
    forecastPanel(ctx,ctx.result.drafts) + table([t('意图', 'Intent'), t('指令', 'Instruction'), t('回答', 'Response')], items) +
    '<button type="button" data-model="export-drafts">'+t('下载草稿 JSON', 'Download draft JSON')+'</button>' :
    empty(t('本次没有生成新草稿。', 'No new drafts were generated.')));
}

function content(ctx) {
  const gaps = Object.entries(ctx.gaps).filter(([, count]) => count > 0);
  const canRun = ctx.local && !ctx.archived && ctx.status?.available && !ctx.busy;
  const dropdown = ctx.ds.map(d => '<option value="'+esc(d.id)+'" '+(ctx.candidate === d.id ? 'selected' : '')+'>'+esc(d.name)+' · v'+esc(d.version)+'</option>').join('');
  const setup = ctx.judgeMode==='backend' ? '<p class="sub">' + esc(operationState(ctx)) + '</p>' : '';
  const preview = judgeControls(ctx,dropdown);
  const draftInfo = '<p>' + t('从当前组合中选择合格记录作为示例，按实际缺口生成最多 3 条草稿。发送内容包括目标意图、语言及脱敏后的示例文本。','Use eligible records in the current mix as examples and generate up to three drafts for actual gaps. The local model receives the target intent, language and masked examples.') + '</p><p class="note">' +
    esc(gaps.map(([key,n]) => intent(key)+' '+n).join(' · ') || t('各意图已达标。', 'All coverage goals are met.')) + '</p>' +
    '<button data-model="drafts" '+(canRun && ctx.ids.length && gaps.length ? '' : 'disabled')+'>'+t('预览合成草稿', 'Preview synthetic drafts')+'</button>' + (!ctx.local?'<p class="sub">'+t('生成草稿需连接本机工作台的合成服务。','Generating drafts requires the local workbench synthesis service.')+'</p>':'') +
    (ctx.ids.length ? forecastPanel(ctx) : '<p>'+t('请先在「组合补数」选入合格批次。','Select an eligible batch in Dataset mix first.')+'</p>');
  const local = '<p>'+t('导出本次运行的标准项目 JSON，在本机运行语义近邻、评测题近邻和主题聚类。命令与模型配置见项目源码中的 docs/models.md。','Export this run as a project JSON file for semantic neighbors, benchmark matching and topic clustering. See docs/models.md in the source package for commands and model settings.')+'</p>' +
    '<pre class="code">python -m datalens.models semantic project.json --out neighbors.json\npython -m datalens.models topics project.json --out topics.json --plot topics.png</pre>' +
    '<button data-model="project">'+t('导出本次运行 JSON','Export run JSON')+'</button>';
  return setup + pane(t('大模型抽样评审','Model sample review'),'audit',preview) +
    '<div data-model-status role="status" class="note">'+esc(ctx.notice || (ctx.busy ? t('模型正在评分…','Model request in progress…') : ''))+'</div>' +
    results(ctx) + calibrationPanel(ctx) + pane(t('按组合缺口合成样本','Draft samples for mix gaps'),'mix',draftInfo) + pane(t('离线语义分析','Offline semantic analysis'),'chart',local) + pane(t('离线报告查看器','Offline report viewer'),'chart',renderReport(ctx));
}

function refresh(ctx) {
  const root = document.querySelector('[data-model-lab]');
  if (ctx === active && root) root.innerHTML = content(ctx);
}

export function modelPage(ds, rs, run, mix, archived = false) {
  const ids = mix.filter(id => rs.some(r => r.id === id && r.status === 'pass'));
  const key = JSON.stringify([run.n,ids,archived]);
  if (active?.key !== key) {
    active?.controller?.abort();
    const ctx = active = {key,ds,rs,ids,run,archived,candidate:ds[0]?.id,local:document.querySelector('meta[name=datalens-runtime]').content === 'local',
      gaps:portfolio(ids,ds,rs,run.task).training.gaps,status:null,busy:false,result:null,notice:''};
    changeJudge(ctx,'demo');
    if (ctx.local && !archived) {
      fetch('./api/model-lab').then(res => res.ok ? res.json() : {available:false})
        .then(status => {ctx.status=status; refresh(ctx);}).catch(() => {ctx.status={available:false};refresh(ctx);});
    }
  }
  return '<div data-model-lab>'+content(active)+'</div>';
}

window.addEventListener('hashchange',()=>{
  if(location.hash==='#models'||!active)return;
  active.controller?.abort();
  active.pendingJudge=null;
  if(active.web)active.web.key='';
});

document.addEventListener('input',event=>{
  if(!active || active.busy || !active.web)return;
  const target=event.target;
  if(target.matches('[data-judge-endpoint],[data-judge-model],[data-judge-key]')){
    if(target.matches('[data-judge-endpoint]')){
      active.web.endpoint=target.value;
      active.web.key='';
      const input=document.querySelector('[data-judge-key]');
      if(input){input.value='';input.placeholder=t('请输入此接口的密钥','Enter the key for this endpoint');}
    } else if(target.matches('[data-judge-model]')) active.web.model=target.value;
    else active.web.key=target.value.trim();
    if(active.pendingJudge){active.pendingJudge=null;document.querySelector('[data-model="send-judge"]')?.closest('.callout')?.remove();}
  }
});

document.addEventListener('change', async event => {
  if(active && event.target.matches('[data-judge-mode]')){
    if(active.busy)return;
    changeJudge(active,event.target.value);refresh(active);return;
  }

  if(active && event.target.matches('[data-judge-count]')){
    const n=event.target.valueAsNumber;
    active.judgeCount=Number.isInteger(n)&&n>=1&&n<=50?n:3;
    event.target.value=active.judgeCount;active.pendingJudge=null;refresh(active);
    return;
  }
  if(active && event.target.matches('[data-cal-gold],[data-cal-model]')){
    const ctx=active, file=event.target.files[0], gold=event.target.hasAttribute('data-cal-gold');
    if(!file) return;
    const slot=gold?'calGold':'calModel', marker=Symbol();
    ctx[slot+'Request']=marker;
    try{
      if(file.size>4*1024*1024)throw Error(t('文件超过 4 MiB。','File exceeds 4 MiB.'));
      const data=JSON.parse(await file.text());
      if(ctx[slot+'Request']!==marker)return;
      if(gold){
        validateGold(data);
        if(data.records.every(row=>row.model))ctx.calModel=null;
      }
      ctx[slot]=data;ctx.calIllustrative=!!ctx.calGold?.illustrative;
      ctx.calResult=ctx.calGold ? calibrate(ctx.calGold,ctx.calModel):null;
      ctx.calNotice=ctx.calGold?'':t('已加载模型评分，请选择金标准。','Model ratings loaded. Select a gold set.');
    }catch(error){if(ctx[slot+'Request']!==marker)return;ctx.calResult=null;ctx.calNotice=error.message;}
    refresh(ctx);return;
  }
  if (active && event.target.matches('[data-model-cluster]')) {
    active.cluster=event.target.value;active.reportPage=0;refresh(active);return;
  }
  if (active && event.target.matches('[data-model-report]')) {
    const ctx=active, file=event.target.files[0];
    if (!file) return;
    const sequence=Symbol();
    ctx.reportRequest=sequence;
    try {
      if (file.size>8*1024*1024) throw Error(t('文件超过 8 MiB。','The file exceeds 8 MiB.'));
      const data=JSON.parse(await file.text());
      if (ctx.reportRequest!==sequence) return;
      ctx.report=validateReport(data,ctx.ds,ctx.run.task.benchmarks);
      ctx.demoDatasets=null;
      ctx.reportNotice='';ctx.cluster='';ctx.reportPage=0;
    } catch (error) {
      if (ctx.reportRequest!==sequence) return;
      ctx.report=null;ctx.reportNotice=error instanceof SyntaxError?t('JSON 格式错误。','Invalid JSON.'):error.message;
    }
    refresh(ctx);return;
  }
  if (active && event.target.matches('[data-model-batch]')) {
    active.candidate = event.target.value;active.pendingJudge=null;
    active.result = null;
    refresh(active);
  }
});

document.addEventListener('click', async event => {
  const button=event.target.closest('[data-model-lab] button[data-model]');
  if (!button) return;
  const op=button.dataset.model, ctx=active;
  if(op==='cancel-judge'){if(ctx.controller)ctx.controller.abort();else {ctx.pendingJudge=null;refresh(ctx);}return;}
  if(op==='prepare-judge'||op==='web-gold'){
    if(ctx.busy||ctx.archived||!isDirect(ctx))return;
    ctx.notice='';ctx.pendingJudge=null;
    try{preparePlan(ctx,op==='web-gold'?'gold':'sample');}
    catch(error){ctx.notice=error.message;}
    refresh(ctx);
    document.querySelector('[data-model="send-judge"]')?.focus();
    return;
  }
  if(op==='send-judge'){
    await runPlan(ctx,refresh,report=>{ctx.calModel=report;ctx.calResult=calibrate(ctx.calGold,report);ctx.calNotice='';});return;
  }
  if(op==='cal-score'){
    if(ctx.busy||ctx.archived||!ctx.status?.available||!ctx.calGold)return;
    const gold=ctx.calGold;
    ctx.busy=true;ctx.calNotice='';refresh(ctx);
    try {
      const res=await fetch('./api/model-lab/gold/score',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({run:ctx.run.n,rows:gold.records.map(r=>r.row)})});
      if(!res.ok)throw Error(t('无法完成盲评，请检查模型与当前运行的记录引用。','Blind scoring failed. Check the model and row references for this run.'));
      const report=await res.json();
      if(ctx.calGold===gold){ctx.calModel=report;ctx.calResult=calibrate(gold,report);}
    } catch(error){if(ctx.calGold===gold)ctx.calNotice=error.message;}
    finally{ctx.busy=false;refresh(ctx);}
    return;
  }
  if(op==='cal-demo'){
    ctx.calGoldRequest=ctx.calModelRequest=null;ctx.calGold=exampleSet();ctx.calModel=null;
    ctx.calResult=calibrate(ctx.calGold);ctx.calIllustrative=true;ctx.calNotice='';refresh(ctx);return;
  }
  if(op==='cal-template')return download('gold-paired-example.json',JSON.stringify(exampleSet(),null,2),'application/json');
  if(op==='judge-export')return download('judge-scores.json',JSON.stringify(ctx.result,null,2),'application/json');
  if(op==='gold-blank'){
    const records=ctx.result.records.map(({row})=>{
      const source=ctx.ds.find(d=>d.id===row.dataset).rows[row.line-1];
      return {row,instruction:source.instruction,context:source.context,response:source.response,human:Object.fromEntries(Object.keys(dimensions).map(k=>[k,null]))};
    });
    return download('human-blind-review.json',JSON.stringify({records},null,2),'application/json');
  }
  if (op==='topic-demo') {
    const request = ctx.reportRequest = Symbol();
    try {
      const [project, data] = await Promise.all(['quality-demo','quality-topics'].map(async name => {
        const response = await fetch('./data/'+name+'.json');
        if (!response.ok) throw Error(t('主题示例载入失败','Could not load the topic example'));
        return response.json();
      }));
      if (ctx.reportRequest !== request) return;
      ctx.report = validateReport(data,project.datasets,project.task.benchmarks);
      ctx.demoDatasets = project.datasets;
      ctx.reportNotice = ''; ctx.cluster = ''; ctx.reportPage = 0;
    } catch (error) {
      if (ctx.reportRequest !== request) return;
      ctx.report = null; ctx.reportNotice = error.message;
    }
    refresh(ctx);
    return;
  }
  if (op==='prev' || op==='next') {ctx.reportPage+=op==='prev'?-1:1;refresh(ctx);return;}
  if (op==='project') return download('project.json', JSON.stringify({task:ctx.run.task,datasets:ctx.ds},null,2),'application/json');
  if (op==='export-drafts') return download('drafts.json',JSON.stringify(ctx.result.drafts,null,2),'application/json');
  if (ctx.busy || ctx.archived || !ctx.status?.available) return;
  ctx.busy=true;ctx.result=null;ctx.op=op;ctx.notice='';refresh(ctx);
  try {
    const response=await fetch('./api/model-lab/'+op,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({run:ctx.run.n,ids:op==='judge'?[ctx.candidate]:ctx.ids,count:op==='judge'?(ctx.judgeCount||3):3})});
    if (!response.ok) throw Error(response.status===409 ? t('运行已更新，请刷新页面。','The run has changed. Refresh the page.') :
      t('请检查本机模型服务、返回格式和样本。','Check the local model service, its response format and sample availability.'));
    ctx.result=await response.json();
  } catch (error) {ctx.notice=error.message;}
  finally {ctx.busy=false;refresh(ctx);}
});
