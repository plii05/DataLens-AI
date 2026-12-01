export const REVIEW_INTENT = '__review__';
const descriptions = {
  refund:'refund return reimbursement money back exchange returned merchandise 退款退货',
  shipping:'shipping shipment delivery tracking parcel courier lost package 物流配送',
  account:'account login authentication profile password recovery sign in 账号登录',
  billing:'billing invoice receipt tax charge card payment statement 账单发票'
};
export function prototypes(goals) {
  return Object.keys(goals).filter(k => k !== REVIEW_INTENT).map(label => ({
    label, text:Object.hasOwn(descriptions,label) ? descriptions[label] : label.replace(/[_-]/g,' ')
  }));
}
function terms(value) {
  const words=value.normalize('NFKC').toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g)||[];
  return words.flatMap(w => /[\u3400-\u9fff]/.test(w) && w.length>1 ? Array.from({length:w.length-1},(_,i)=>w.slice(i,i+2)) : [w]);
}
function represent(text,model) {
  const counts=new Map();
  for (const term of terms(text)) counts.set(term,1+(counts.get(term)||0));
  const vector=new Array(model.dimensions).fill(0);
  for (const [word,n] of counts) {
    if (!Object.hasOwn(model.terms,word)) continue;
    const [idf,...coords]=model.terms[word];
    for (let i=0;i<vector.length;i++) vector[i]+=coords[i]*idf*(1+Math.log(n));
  }
  const length=Math.hypot(...vector)||1;
  return {vector:vector.map(x=>x/length),terms:new Set(counts.keys())};
}
export function intentEmbedding(text,model) {
  return represent(text,model).vector;
}
export function browserScorer(labels,model) {
  const targets=labels.map(({label,text})=>({label,...represent(text,model)}));
  return text=>{
    const query=represent(text,model);
    return targets.map(target=>{
      const cosine=query.vector.reduce((n,x,i)=>n+x*target.vector[i],0);
      let n=0;
      for(const term of target.terms) if(query.terms.has(term)) n++;
      const lexical=n/Math.sqrt((target.terms.size||1)*(query.terms.size||1));
      // The direct-overlap channel also supports goal names beyond the fitted vocabulary.
      return {label:target.label,score:Math.min(1,Math.max(0,cosine,lexical))};
    });
  };
}
export function shouldClassify(row,mode) {
  return mode==='audit' || (mode==='missing' && ['',REVIEW_INTENT].includes(row.intent));
}
export function assignIntent(row,scores,method,mode) {
  if (!shouldClassify(row,mode)) return row;
  const ranking=[...scores].sort((a,b)=>b.score-a.score || a.label.localeCompare(b.label));
  const best=ranking[0], score=best?.score||0, margin=score-(ranking[1]?.score||0);
  const supplied=row.intent===REVIEW_INTENT?'':row.intent;
  const cutoff=method.startsWith('local:') ? .45 : .55;
  const reason=!best || score<cutoff ? 'weak' : margin<.10 ? 'ambiguous' :
    supplied && best.label!==supplied ? 'disagreement' : 'accepted';
  return {...row,intent:reason==='accepted'?best.label:REVIEW_INTENT,classification:{
    source_label:supplied, candidate:best?.label||'', score:Number(score.toFixed(4)),
    margin:Number(margin.toFixed(4)), cutoff, min_margin:.10, reason, method
  }};
}

let browserModel;
async function loadModel() {
  if(!browserModel) {
    browserModel=fetch('./data/intent-vectors.json').then(r=>{if(!r.ok) throw Error('Cannot load intent vectors');return r.json();}).catch(e=>{browserModel=null;throw e;});
  }
  return browserModel;
}
export async function classifyImports(rows,goals,mode,encoder) {
  if (mode==='off' || !rows.some(row=>shouldClassify(row,mode))) return rows;
  const labels=prototypes(goals);
  const text=row=>[row.instruction,row.context].filter(Boolean).join('\n').slice(0,6000);
  const output=[...rows];
  if (encoder==='local') {
    const indices=rows.map((r,i)=>shouldClassify(r,mode)?i:-1).filter(i=>i>=0);
    for(let pos=0;pos<indices.length;pos+=128) {
      const chunk=indices.slice(pos,pos+128);
      const reply=await fetch('./api/classification',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({labels,texts:chunk.map(i=>text(rows[i]))})});
      if(!reply.ok) throw Error('Local SentenceTransformer unavailable. Check DATALENS_EMBEDDING_MODEL.');
      const result=await reply.json();
      for(const [j,i] of chunk.entries()) output[i]=assignIntent(rows[i],result.scores[j],result.method,mode);
    }
  } else {
    const model=await loadModel(), score=browserScorer(labels,model);
    for(let i=0;i<rows.length;i++) {
      if(shouldClassify(rows[i],mode)) output[i]=assignIntent(rows[i],score(text(rows[i])),model.version,mode);
      if(i && i%1000===0) await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  return output;
}
