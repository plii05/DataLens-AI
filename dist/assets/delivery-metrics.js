import {norm,contentKey} from './engine.js';
import {piiCategories} from './pii.js';
import {benchmarkMatcher} from './deep-scan.js';

export function originalVersion(dataset,versions) {
  const visited=new Set();
  let d=dataset;
  while(d.parent && versions[d.parent] && !visited.has(d.id)){
    visited.add(d.id);
    d=versions[d.parent];
  }
  return d;
}

// Comparable delivery quality, independent of any model score or supplier claims.
// Apply the same task to both sides of a recheck. Count each rejected row once.
export function deliveryEvaluator(task){
  const match=benchmarkMatcher(task.benchmarks);
  const owned=new Set((task.procurement?.history?.rows||[]).map(contentKey));
  return dataset=>{
    const seen=new Set();
    let clean=0,duplicates=0,eligible=0,exact=0,ngram=0,pii=0;
    for(const row of dataset.rows){
      const hit=match(row.instruction),sensitive=piiCategories(row).length>0;
      if(hit?.kind==='benchmark')exact++;
      else if(hit)ngram++;
      if(sensitive)pii++;
      if(!norm(row.instruction)||!norm(row.response))continue;
      if(task.language && task.language!=='any' && norm(row.language)!==task.language)continue;
      const key=contentKey(row);
      eligible++;
      if(seen.has(key)||owned.has(key))duplicates++;
      // A prior purchase changes novelty and billing, not the intrinsic quality of an answer.
      if(!seen.has(key)&&!hit&&!sensitive&&norm(row.intent)!=='__review__')clean++;
      seen.add(key);
    }
    return {total:dataset.rows.length,clean,rate:dataset.rows.length?clean/dataset.rows.length:null,
      duplicates,eligible,duplicateRate:eligible?duplicates/eligible:null,overlap:exact+ngram,exact,ngram,pii};
  };
}
