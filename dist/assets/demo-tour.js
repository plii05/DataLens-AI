import {cleanRows as removeBenchmarks} from './engine.js';
import {scanRows,cleanRows as cleanDelivery} from './deep-scan.js';
import {language} from './locale.js';
import {esc} from './ui.js';

const t=(zh,en)=>language()==='en'?en:zh;
const routeFor={pricing:'procurement',evidence:'qa',sandbox:'mix'};
const requested=new URLSearchParams(globalThis.location?.search||'').get('tour');
export const tour=Object.hasOwn(routeFor,requested)?requested:null;

export function tourLinks(){
  const labels={
    pricing:t('体验 B 批次阶梯议价','Compare Batch B pricing'),
    evidence:t('追溯 B 批次第 1 条记录','Trace Batch B, row 1'),
    sandbox:t('调预算，导出 ChatML','Set a budget and export ChatML')
  };
  return '<nav class="demo-links" aria-label="'+t('演示导览','Demo walkthrough')+'"><strong>'+t('试用演示','Try the demo')+'</strong>'+
    Object.entries(routeFor).map(([name,route])=>'<a class="btn" href="?tour='+name+'#'+route+'">'+esc(labels[name])+'</a>').join('')+'</nav>';
}

// A fresh, in-memory fixture runs through the same remediation functions as an actual delivery.
export function demoWorkspace(fixture, kind) {
  const {task,datasets}=structuredClone(fixture);
  const versions=Object.fromEntries(datasets.map(d=>[d.id,d]));
  const ids=datasets.map(d=>d.id);
  if(kind==='pricing'){
    const b=datasets.find(d=>d.key==='B');
    task.procurement.settlements[b.id].mode='increment';
  }
  if(kind==='sandbox'){
    for(const [i,d] of datasets.entries()){
      if(!['A','B'].includes(d.key))continue;
      const clean=d.key==='B'?cleanDelivery(d.rows,scanRows(d.rows,task.benchmarks)):null;
      const rows=clean?clean.rows:removeBenchmarks(d,task);
      const next={...d,id:d.id+'-tour-v2',parent:d.id,version:2,rows,claimed:rows.length,
        note:clean?'深度清洗':'移除评测重合指令'};
      if(clean)next.lineage={parent:d.id,ruleVersion:clean.ruleVersion,changes:clean.changes};
      versions[next.id]=next;ids[i]=next.id;
    }
  }
  return {revision:1,versions,runs:[{n:1,reason:'打开采购案例',at:new Date().toISOString(),task,ids,selection:null}]};
}

export function tourNext(){
  const destination={pricing:['?tour=evidence#qa',t('下一步：查看 B 批次第 1 条隐私记录','Next: inspect Batch B’s sensitive record')],
    evidence:['?tour=sandbox#mix',t('下一步：推演采购预算并导出训练数据','Next: simulate a budget and export training data')],
    sandbox:['./#overview',t('完成演示，返回工作台','Finish demo and return to workspace')]}[tour];
  return destination?'<aside class="tour-next"><a class="btn" href="'+destination[0]+'">'+esc(destination[1])+'</a></aside>':'';
}
