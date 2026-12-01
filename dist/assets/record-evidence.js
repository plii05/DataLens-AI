import {contentKey, kinds, norm} from './engine.js';
import {language, tr} from './locale.js';
import {maskText} from './pii.js';
import {btn, esc, intent} from './ui.js';

const label = (zh,en) => language()==='en' ? en : zh;
const safe = value => esc(maskText(value));
const escapedPattern = value => String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

export function explicitRecords(question, datasets) {
  const citations = [];
  for (const d of datasets) {
    const pattern = new RegExp('(?:^|[^a-z0-9])(?:batch[\\s-]*)?'+escapedPattern(d.key)+'\\s*(?:批次)?\\s*(?:#|＃|第)\\s*(\\d+)', 'gi');
    for (const match of question.matchAll(pattern)) {
      const line = Number(match[1]);
      if (!citations.some(ref=>ref.id===d.id && ref.line===line))
        citations.push({id:d.id,line,available:line>=1 && line<=d.rows.length});
    }
  }
  return citations;
}

export function supportingRecords(results, question) {
  const wanted = /隐私|敏感|手机|pii|phone|privacy/i.test(question) ? 'pii'
    : /评测|泄漏|benchmark|leak/i.test(question) ? 'overlap'
    : /重复|duplicate/i.test(question) ? 'duplicate' : '';
  const citations = [];
  for (const result of results) {
    const lines = new Set(result.issues.filter(i=>!wanted||i.kind===wanted).map(i=>i.line));
    if (!lines.size && !wanted && result.valid.length) lines.add(result.valid[0]+1);
    for (const line of Array.from(lines).slice(0,4)) citations.push({id:result.id,line});
  }
  return citations;
}

export function citationLink(d, line) {
  return btn(d.key+' · v'+d.version+' #'+line,'record-evidence','file','chip',
    'data-id="'+esc(d.id)+'" data-line="'+Number(line)+'"');
}

function recordBlock(row) {
  return [[label('指令','Instruction'),row.instruction],[label('上下文','Context'),row.context],
    [label('回答','Response'),row.response]].filter(([,v])=>v).map(([k,v])=>
      '<section><h3>'+k+'</h3><p class="code">'+safe(v)+'</p></section>').join('');
}

export function recordEvidence(d,line,result,task,versions) {
  const row=d.rows[line-1], matches=result.issues.filter(i=>i.line===line);
  const parts=[];
  if(matches.some(i=>i.kind==='overlap')){
    const prompt=task.benchmarks.find(q=>norm(q)===norm(row.instruction));
    if(prompt)parts.push('<h3>'+label('重合的评测题','Matching benchmark question')+'</h3><p class="code">'+safe(prompt)+'</p>');
  }
  if(matches.some(i=>i.kind==='duplicate')){
    const key=contentKey(row);
    const index=d.rows.findIndex((r,i)=>i<line-1 && contentKey(r)===key);
    if(index>=0)parts.push('<h3>'+label('同批首次出现','First occurrence in this batch')+'</h3>'+citationLink(d,index+1));
  }
  if(d.parent && versions[d.parent] && row.id){
    const previous=versions[d.parent], old=previous.rows.filter(r=>r.id===row.id);
    if(old.length===1 && d.rows.filter(r=>r.id===row.id).length===1)
      parts.push('<details><summary>'+label('对照上一版本','Compare with previous version')+' · v'+previous.version+'</summary>'+recordBlock(old[0])+'</details>');
  }
  const history=task.procurement?.history;
  if(history?.rows?.length){
    const key=contentKey(row), index=history.rows.findIndex(r=>contentKey(r)===key);
    if(index>=0)parts.push('<details><summary>'+label('历史库中相同的记录','Matching record in inventory')+' #'+(index+1)+'</summary>'+recordBlock(history.rows[index])+'</details>');
  }
  const controls=[line>1?citationLink(d,line-1):'',line<d.rows.length?citationLink(d,line+1):''].join('');
  return '<div class="form evidence-body"><p class="sub">'+safe(d.name)+' · v'+d.version+' · '+safe(intent(row.intent))+'</p>'+
    '<div class="callout">'+(matches.length?matches.map(i=>safe(tr(kinds[i.kind])+' · '+i.detail)).join('<br>'):
      label('本行未触发当前验收规则中的问题。','No issue was flagged for this row under the current rules.'))+'</div>'+
    recordBlock(row)+parts.join('')+(controls?'<div><h3>'+label('相邻记录','Adjacent records')+'</h3><div class="chips">'+controls+'</div></div>':'')+
    '<p class="note">'+label('行号从 1 开始，按该版本的文件顺序排列。敏感字段在此处以占位符显示。','Row numbers start at 1 in this version. Detected sensitive values are masked in this view.')+'</p></div>';
}
