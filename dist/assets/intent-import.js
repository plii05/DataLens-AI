import {language} from './locale.js';
import {esc,intent,table,td} from './ui.js';
import {classifyImports,REVIEW_INTENT} from './classification.js';

const t=(zh,en)=>language()==='en'?en:zh;
const reasonText = reason => ({
  accepted:t('自动通过','Assigned'), weak:t('相似度低','Low similarity'),
  ambiguous:t('场景得分接近','Small margin'), disagreement:t('与供方标签冲突','Supplier label conflict')
})[reason]||'';
const showIntent = k=>k===REVIEW_INTENT?t('待核实','Pending review'):intent(k);
export function intentControls(local) {
  return '<fieldset class="form"><legend>'+t('导入时归类','Intent classification')+'</legend>'+
    '<label class="field">'+t('处理范围','Labels to classify')+'<select name="classify-mode">'+
    '<option value="missing">'+t('仅补齐无标签样本','Fill missing labels')+'</option>'+
    '<option value="audit">'+t('补齐并核对供应商标签','Fill and audit supplier labels')+'</option>'+
    '<option value="off">'+t('沿用交付标签','Keep supplied labels')+'</option></select></label>'+
    (local?'<label class="field">'+t('向量模型','Encoder')+'<select name="classify-encoder"><option value="browser">Support LSA</option><option value="local">'+t('本机 SentenceTransformer（需配置）','Local SentenceTransformer (configuration required)')+'</option></select></label>':'')+
    '<p class="sub">'+t('按当前任务类型比较指令与上下文。Support LSA 使用客服语料向量，得分过低、接近或标签冲突的记录进入待核实。','Compares prompts and context against the task intents. Support LSA uses customer-service vectors. Weak, ambiguous or conflicting matches go to review.')+'</p>'+
    '<div class="actions"><button type="button" data-act="classify-preview">'+t('预览前 20 条归类','Preview first 20 rows')+'</button><button type="button" data-act="classify-example">'+t('试用无标签样例','Try sample records')+'</button><a href="./data/unlabeled-sample.json" download>'+t('下载无标签样例','Download unlabeled example')+'</a></div>'+
    '<div id="classify-preview" aria-live="polite"></div></fieldset>';
}
export function classifyMapped(rows,task,form) {
  const mode=form.elements['classify-mode'].value;
  if(mode==='off') return Promise.resolve(rows.map(r=>({...r,intent:r.intent||'other'})));
  return classifyImports(rows,task.goals,mode,form.elements['classify-encoder']?.value||'browser');
}
export function previewTable(rows) {
  return table([t('行','Row'),t('供方标签','Supplied'),t('归类结果','Assigned intent'),
    t('候选 / 相似度','Candidate / similarity'),t('依据','Reason')],
    rows.map((r,i)=>{const c=r.classification;return td(i+1,esc(c?c.source_label||'—':r.intent),
      esc(showIntent(r.intent)),c?esc(showIntent(c.candidate))+' · '+c.score.toFixed(2):'—',
      c?esc(reasonText(c.reason)):t('沿用交付标签','Supplied label'));}));
}
export function intentEvidence(row,goals,archived) {
  const c=row.classification;
  if(!c) return '';
  const terms=[
    [t('交付标签','Supplier label'),c.source_label||'—'],[t('模型候选','Candidate'),showIntent(c.candidate)],
    [t('相似度 / 分差','Similarity / margin'),Number(c.score).toFixed(3)+' / '+Number(c.margin).toFixed(3)],
    [t('自动判定','Decision'),reasonText(c.reason)],[t('模型','Encoder'),c.method]
  ];
  if(c.reviewed_intent) terms.push([t('人工确认','Human review'),showIntent(c.reviewed_intent)]);
  const review=row.intent===REVIEW_INTENT&&!archived?'<div class="actions"><label class="field">'+t('核实场景','Reviewed intent')+
    '<select id="review-intent">'+Object.keys(goals).filter(k=>k!==REVIEW_INTENT).map(k=>'<option value="'+esc(k)+'">'+esc(intent(k))+'</option>').join('')+
    '</select></label><button type="button" data-act="resolve-intent">'+t('保存复核版本','Save reviewed version')+'</button></div>':'';
  return '<section><h3>'+t('归类依据','Classification evidence')+'</h3><dl class="kv">'+
    terms.map(([key,val])=>'<dt>'+esc(key)+'</dt><dd>'+esc(val)+'</dd>').join('')+'</dl>'+review+'</section>';
}
export function reviewRowsLink(d) {
  const count=d.rows.reduce((n,r)=>n+(r.intent===REVIEW_INTENT),0);
  return count?'<button type="button" data-id="'+esc(d.id)+'" data-act="review-intents">'+t('待核实场景','Review unassigned intents')+' · '+count+'</button>':'';
}
