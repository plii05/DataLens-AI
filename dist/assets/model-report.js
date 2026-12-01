import {esc, table, td} from './ui.js';
import {maskText} from './pii.js';
import {language} from './locale.js';

const t = (zh, en) => language() === 'en' ? en : zh;
const isCluster = n => Number.isSafeInteger(n) && n >= -1;
const isScore = n => Number.isFinite(n) && Math.abs(n) <= 1;
const pageSize = 20;

export function validateReport(value, datasets, benchmarks) {
  const byId = new Map(datasets.map(d => [d.id, d]));
  const knownRow = ref => ref && byId.has(ref.dataset) && Number.isSafeInteger(ref.line) &&
    ref.line > 0 && ref.line <= byId.get(ref.dataset).rows.length;
  const fail = () => {throw Error(t('报告格式或记录引用与本次运行不匹配。','The report format or row references do not match this run.'));};
  if (!value || typeof value !== 'object') fail();
  if (Array.isArray(value.points)) {
    if (!value.points.length || !['umap','pca'].includes(value.projection) ||
      !Array.isArray(value.groups) || value.clustering !== 'HDBSCAN') fail();
    const counts = new Map();
    for (const point of value.points) {
      if (!knownRow(point) || !isCluster(point.cluster) || !Array.isArray(point.xy) ||
        point.xy.length !== 2 || !point.xy.every(v => Number.isFinite(v) && Math.abs(v) < 1e100)) fail();
      counts.set(point.cluster, (counts.get(point.cluster) || 0) + 1);
    }
    for (const group of value.groups) {
      if (!isCluster(group.cluster) || !counts.has(group.cluster) || group.size!==counts.get(group.cluster) ||
        !Array.isArray(group.words) || group.words.length>100 ||
        !group.words.every(w => typeof w === 'string' && w.length <= 500)) fail();
      counts.delete(group.cluster);
    }
    if (counts.size) fail();
    return {kind:'topics', points:value.points, groups:value.groups, projection:value.projection};
  }
  if (!Array.isArray(value.duplicates) || !Array.isArray(value.benchmark_neighbors) ||
      !Array.isArray(value.benchmarks) || value.benchmarks.length!==benchmarks.length ||
      !value.benchmarks.every((b,i) => b===benchmarks[i]) || !isScore(value.threshold)) fail();
  const matches = [];
  for (const pair of value.duplicates) {
    if (!knownRow(pair?.row) || !knownRow(pair.neighbor) || !isScore(pair.cosine)) fail();
    matches.push({row:pair.row,neighbor:pair.neighbor,cosine:pair.cosine});
  }
  for (const pair of value.benchmark_neighbors) {
    if (!knownRow(pair?.row) || !Number.isSafeInteger(pair.benchmark_index) ||
      pair.benchmark_index<1 || pair.benchmark_index>benchmarks.length || !isScore(pair.cosine)) fail();
    matches.push({row:pair.row,benchmark:pair.benchmark_index,cosine:pair.cosine});
  }
  return {kind:'semantic',matches,threshold:value.threshold};
}

function scatter(points, allCount, projection) {
  let left=Infinity, right=-Infinity, bottom=Infinity, top=-Infinity;
  for (const {xy:[x,y]} of points) {
    left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);
  }
  const colors=['#3771ca','#c67734','#9672c7','#567695','#a55878','#4d83b5'];
  const step=Math.max(1,Math.ceil(points.length/1200));
  const dots=[];
  for (let i=0;i<points.length;i+=step) {
    const {xy:[x,y],cluster}=points[i];
    const cx=right===left?250:12+476*(x-left)/(right-left);
    const cy=top===bottom?110:208-196*(y-bottom)/(top-bottom);
    dots.push('<circle cx="'+cx.toFixed(1)+'" cy="'+cy.toFixed(1)+'" r="3" fill="'+(cluster<0?'#939aa7':colors[cluster%colors.length])+'"/>');
  }
  const caption=projection.toUpperCase()+' · '+t('绘制点数','Plotted points')+' '+dots.length+' / '+allCount;
  return '<figure><svg role="img" aria-label="'+esc(caption)+'" width="500" style="max-width:100%;height:auto" viewBox="0 0 500 220">'+dots.join('')+'</svg><figcaption>'+esc(caption)+'</figcaption></figure>';
}

export function renderReport(ctx) {
  const controls='<label>'+t('载入本次运行的主题或近邻报告（JSON，最多 8 MiB）','Open a topic or neighbor report for this run (JSON, up to 8 MiB)')+
    ' <input data-model-report type="file" accept=".json,application/json"></label>';
  const demo = '<button type="button" data-model="topic-demo">'+t('查看内置主题示例','Explore sample clusters')+'</button>';
  const caption = ctx.demoDatasets && ctx.report ? '<p class="note">'+t('合成样例 · 字符级 LSA、PCA 与 HDBSCAN','Synthetic demo · character LSA, PCA and HDBSCAN')+'</p>' : '';
  if (!ctx.report) return controls+demo+'<p role="status">'+esc(ctx.reportNotice || '')+'</p>';
  const report=ctx.report;
  const byId=new Map((ctx.demoDatasets || ctx.ds).map(d=>[d.id,d]));
  const snippet=text => esc(maskText(String(text)).slice(0,180));
  const source = ref => {
    const d=byId.get(ref.dataset);
    return esc(d.name)+' · v'+esc(d.version)+' · #'+ref.line+'<br>'+snippet(d.rows[ref.line-1].instruction);
  };
  let overview='', heads, rows, total;
  const first=ctx.reportPage*pageSize;
  if (report.kind==='topics') {
    const label=id=>id===-1?t('未归类','Unassigned'):t('主题','Cluster')+' '+id;
    const groups=report.groups.map(g=>'<option value="'+g.cluster+'" '+(String(g.cluster)===ctx.cluster?'selected':'')+'>'+esc(label(g.cluster))+' ('+g.size+') · '+snippet(g.words.join(', '))+'</option>');
    overview='<label>'+t('筛选主题','Filter cluster')+' <select data-model-cluster><option value="">'+t('全部主题','All clusters')+'</option>'+groups.join('')+'</select></label>';
    const items=ctx.cluster===''?report.points:report.points.filter(p=>String(p.cluster)===ctx.cluster);
    total=items.length;
    overview+=scatter(items,total,report.projection);
    heads=[t('主题','Cluster'),t('原始记录','Source record')];
    rows=items.slice(first,first+pageSize).map(p=>td(esc(label(p.cluster)),source(p)));
  } else {
    total=report.matches.length;
    overview='<p>'+t('余弦相似度阈值','Cosine threshold')+' '+report.threshold+'</p>';
    heads=[t('原始记录','Source record'),t('最近邻','Nearest match'),t('相似度','Cosine similarity')];
    rows=report.matches.slice(first,first+pageSize).map(p=>td(source(p.row),p.neighbor?source(p.neighbor):
      t('评测题','Benchmark')+' #'+p.benchmark+'<br>'+snippet(ctx.run.task.benchmarks[p.benchmark-1]),p.cosine.toFixed(3)));
  }
  const counter=total?(first+1)+'–'+Math.min(total,first+pageSize)+' / '+total:'0 / 0';
  return controls+demo+caption+overview+table(heads,rows)+'<div class="actions"><button type="button" data-model="prev" '+(!first?'disabled':'')+'>'+t('上一页','Previous')+'</button>'+counter+
    '<button type="button" data-model="next" '+(first+pageSize>=total?'disabled':'')+'>'+t('下一页','Next')+'</button></div>';
}
