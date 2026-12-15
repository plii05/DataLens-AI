import {maskText,piiCategories} from './pii.js';

export const norm=s=>String(s??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
export const contentKey=r=>JSON.stringify([norm(r.instruction),norm(r.context),norm(r.response)]);

// Word segments for Latin scripts, individual Han characters for Chinese.
// Lengths throughout this module are estimates, independent of model vocabulary.
export function words(text) {
  return norm(text).match(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu) || [];
}

export function* grams(tokens, size) {
  for (let i = 0; i <= tokens.length - size; i++) yield tokens.slice(i, i + size).join(' ');
}

// Compile the reference once for each scan, without the cost of a full MinHash pass.
export function benchmarkMatcher(benchmarks=[]) {
  const exact = new Map(), fragments = new Map();
  benchmarks.forEach((prompt,index)=>{
    const key=norm(prompt);
    if (!key) return;
    if (!exact.has(key)) exact.set(key,index);
    for(const gram of grams(words(key),13)) if(!fragments.has(gram)) fragments.set(gram,index);
  });
  return instruction=>{
    const key=norm(instruction);
    if(exact.has(key))return {kind:'benchmark',index:exact.get(key),gram:null};
    if(fragments.size)for(const gram of grams(words(key),13)) {
      if(fragments.has(gram))return {kind:'ngram',index:fragments.get(gram),gram:maskText(gram)};
    }
    return null;
  };
}

// Compile once per task. Callers deduplicate against inventory before checking
// eligibility so a rejected first copy cannot be replaced by a later duplicate.
export function trainingCheck(task={},filterFlagged=true){
  const match=benchmarkMatcher(task.benchmarks);
  return row=>{
    const prompt=norm(row.instruction),hit=match(prompt);
    const sensitive=piiCategories(row).length>0;
    const scene=norm(row.intent)||'other';
    let reason=null;
    if(hit)reason=hit.kind;
    else if(!prompt||!norm(row.response))reason='missing';
    else if(filterFlagged && scene==='__review__')reason='review';
    else if(task.language && task.language!=='any' && norm(row.language)!==norm(task.language))reason='language';
    else if(filterFlagged && sensitive)reason='pii';
    return {prompt,hit,sensitive,scene,reason};
  };
}
