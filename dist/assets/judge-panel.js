import {endpointFor,pickRows,goldRows,scoreBrowser,maskedMaterial} from './browser-judge.js';
import {esc,table,td} from './ui.js';
import {language} from './locale.js';
const t=(zh,en)=>language()==='en'?en:zh;

const presets={
  openai:{endpoint:'https://api.openai.com/v1',model:'',key:''},
  ollama:{endpoint:'http://localhost:11434/v1',model:'',key:''}
};
export function changeJudge(ctx,mode){
  ctx.judgeMode=mode;
  ctx.web={...(presets[mode]||{endpoint:'',model:'',key:''})};
  ctx.pendingJudge=null;
  ctx.result=null;
  ctx.notice='';
}
export function isDirect(ctx){return ['openai','ollama'].includes(ctx.judgeMode);}
function fixture(){
  const names=[t('指令遵循','Instruction following'),t('事实准确性','Factual accuracy'),t('逻辑连贯性','Logical coherence'),t('内容充分性','Response depth')];
  const reasons=[
    t('回答直接处理用户提出的取件问题。','Directly addresses the pickup question.'),
    t('样本中没有承运商政策，无法核实是否提供改投服务。','The sample has no carrier policy to verify that rerouting is available.'),
    t('建议先联系承运商，再安排可用的取件点。','The suggested escalation and pickup sequence is coherent.'),
    t('给出了下一步，但没有说明承运商无法改投时怎么办。','Provides a next step but omits what to do if the carrier cannot reroute.')];
  return '<p class="sub">'+t('内置示例评分 · 取自 Batch-B 第 1 条，展示评分口径。','Preset example ratings for Batch-B, row 1, illustrating the rubric.')+'</p>'+
    '<blockquote>My parcel is at a locker that is out of service. Where can I collect it?<br>“Ask the carrier to move the parcel to an accessible pickup point.”</blockquote>'+
    table([t('维度','Criterion'),t('评分 / 5','Score / 5'),t('理由','Rationale')],names.map((name,i)=>td(name,[5,t('待核实','Unverified'),4,3][i],reasons[i])));
}
export function judgeControls(ctx,dropdown){
  const opts=[['demo',t('内置评分示例','Preset example')],['openai',t('云端或自定义接口','Hosted or custom endpoint')],['ollama',t('本机 Ollama','Ollama on this device')]];
  if(ctx.local)opts.push(['backend',t('已配置的本机服务','Configured local service')]);
  const disabled=ctx.busy?' disabled':'';
  const picker='<label class="field">'+t('评估引擎','Evaluation engine')+'<select data-judge-mode'+disabled+'>'+opts.map(([v,l])=>'<option value="'+v+'" '+(v===ctx.judgeMode?'selected':'')+'>'+l+'</option>').join('')+'</select></label>';
  if(ctx.judgeMode==='demo')return picker+fixture();
  const web=isDirect(ctx);
  const form=web?'<div class="twocol"><label class="field">'+t('接口地址','Endpoint URL')+'<input type="url" data-judge-endpoint value="'+esc(ctx.web.endpoint)+'"'+disabled+'></label>'+
    '<label class="field">'+t('模型名称','Model name')+'<input data-judge-model maxlength="200" value="'+esc(ctx.web.model)+'" placeholder="'+(ctx.judgeMode==='ollama'?'qwen3:8b':'gpt-4.1-mini')+'"'+disabled+'></label></div>'+
    '<label class="field">'+t('API 密钥（按服务商要求填写）','API key (if required by the provider)')+'<input type="password" autocomplete="off" data-judge-key placeholder="'+(ctx.web.key?t('本页已填写','Entered for this page'):t('仅保存在本页内存中','Held only in page memory'))+'"'+disabled+'></label>'+
    (ctx.judgeMode==='ollama'?'<p class="note">'+t('请先启动 Ollama，并在 OLLAMA_ORIGINS 中允许当前站点','Start Ollama and allow this site in OLLAMA_ORIGINS')+' <code>'+esc(location.origin)+'</code>。</p>':''):'';
  const controls='<div class="actions"><label class="field">'+t('候选批次','Candidate batch')+'<select data-model-batch'+disabled+'>'+dropdown+'</select></label><label class="field">'+t('抽样数量','Sample size')+'<input type="number" data-judge-count min="1" max="50" value="'+(ctx.judgeCount||3)+'"'+disabled+'></label>'+
    '<button type="button" data-model="'+(web?'prepare-judge':'judge')+'" '+(ctx.archived||ctx.busy||(!web&&!ctx.status?.available)?'disabled':'')+'>'+t(web?'预览待评分样本':'抽样评分',web?'Preview sample':'Score sample')+'</button></div>';
  const description='<p>'+t('按场景和文本长度分层抽样，优先覆盖稀有样本。','Samples are stratified by intent and text length, starting with rare strata.')+'</p>';
  const target=ctx.pendingJudge;
  let preview='';
  if(target){
    const labels=target.plan.rows.map(r=>(ctx.ds.find(d=>d.id===r.row.dataset)?.name||r.row.dataset)+' #'+r.row.line);
    const excerpt=target.plan.rows.map((r,i)=>'<details><summary>'+esc(labels[i])+'</summary><pre class="code" style="white-space:pre-wrap">'+esc(JSON.stringify(maskedMaterial(r.source),null,2))+'</pre></details>').join('');
    preview='<div class="callout"><strong>'+t('确认发送到所选模型','Confirm model request')+'</strong><p>'+t('接收接口','Endpoint')+' <code>'+esc(target.config.endpoint)+'</code> · '+esc(target.config.model)+'</p><p>'+t('待发送记录','Rows to send')+' ('+labels.length+') · '+esc(labels.join('、'))+'</p><p>'+t('每条请求只含已遮盖常见敏感信息的指令、上下文和回答，每个字段最多 6,000 字符。若填了密钥，将随请求发给上述接口。服务商可能收取推理费用。','Each request sends the masked instruction, context and answer, up to 6,000 characters per field. Any entered key goes to the endpoint above. Provider charges may apply.')+'</p>'+
    '<details><summary>'+t('核对将发送的正文','Inspect the exact text to send')+'</summary>'+excerpt+'</details>'+
    '<button type="button" data-model="send-judge" '+(ctx.busy?'disabled':'')+'>'+t('发送并评分','Send and score')+'</button> <button type="button" data-model="cancel-judge">'+t(ctx.busy?'停止后续请求':'取消',ctx.busy?'Stop requests':'Cancel')+'</button></div>';
  }
  return picker+form+description+controls+preview;
}

export function preparePlan(ctx,kind){
  const config={...ctx.web,endpoint:endpointFor(ctx.web.endpoint),model:ctx.web.model.trim()};
  const gold=kind==='gold'?ctx.calGold:null;
  const plan=gold?{rows:goldRows(ctx.ds,gold.records),sampling:{method:'gold references'}}:
    pickRows(ctx.ds.find(d=>d.id===ctx.candidate),ctx.judgeCount||3);
  if(!config.model||!plan.rows.length)throw Error(t('请填写模型名称，并选择有可评审记录的批次。','Enter a model name and select a batch with reviewable rows.'));
  ctx.pendingJudge={kind,gold,config,plan};
}
export async function runPlan(ctx,refresh,onGold){
  const job=ctx.pendingJudge;
  if(!job||ctx.busy||ctx.archived)return;
  const controller=new AbortController();
  ctx.controller=controller;ctx.busy=true;ctx.notice='';refresh(ctx);
  try{
    const report=await scoreBrowser(job.plan,job.config,{signal:controller.signal,onProgress:(n,total)=>{
      ctx.notice=t('已完成','Reviewed')+' '+n+' / '+total;
      const status=document.querySelector('[data-model-status]');
      if(status)status.textContent=ctx.notice;
    }});
    if(job.gold){if(ctx.calGold===job.gold)onGold(report);}
    else {ctx.result=report;ctx.op='judge';}
  }catch(error){ctx.notice=error.message;}
  finally{ctx.pendingJudge=null;ctx.controller=null;ctx.busy=false;refresh(ctx);}
}
