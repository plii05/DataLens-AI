import {classifyComplexity} from './complexity.js';
import {contentKey, norm} from './engine.js';

import {maskText, sensitiveFields, piiCategories} from './pii.js';
export {maskText} from './pii.js';

export const ruleVersion = 'quality-scan/1.1';
const textFields = ['instruction', 'context', 'response'];
// Word segments for Latin scripts, individual Han characters for Chinese.
// Lengths throughout this module are estimates, independent of model vocabulary.
function words(text) {
  return norm(text).match(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu) || [];
}

function estimate(text) {
  const parts = String(text ?? '').match(/\p{Script=Han}|[A-Za-z0-9]+|[^\s]/gu) || [];
  return parts.reduce((n, part) => n + Math.ceil(part.length / 4), 0);
}

function hash(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

function hashShingles(text) {
  const chars = Array.from(norm(text));
  const values = new Set();
  for (let i = 0; i < chars.length - 3; i++) values.add(hash(chars.slice(i, i + 4).join('')));
  return values;
}

function signatureBands(shingles) {
  const sig = new Uint32Array(24).fill(0xffffffff);
  for (const value of shingles) {
    for (let k = 0; k < sig.length; k++) {
      let x = value ^ Math.imul(k + 1, 0x9e3779b1);
      x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
      x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
      const permutation = (x ^ (x >>> 16)) >>> 0;
      if (permutation < sig[k]) sig[k] = permutation;
    }
  }
  const bands = [];
  for (let i = 0; i < sig.length; i += 3) bands.push(i + ':' + sig.slice(i, i + 3).join('.'));
  return bands;
}

function jaccard(left, right) {
  let common = 0;
  for (const key of left) if (right.has(key)) common++;
  return common / (left.size + right.size - common);
}

function* grams(tokens, size) {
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

const combineText = row => textFields.map(k => norm(row[k])).join('\n');
const kinds = ['missing','exact','fuzzy','benchmark','ngram','pii','toxicity','bias','garbled','long'];

// Keep 4 representatives per LSH bucket. At most 32 candidates per record.
// Hash collisions only create candidate pairs; approximate scores require review.
export function scanRows(rows, benchmarks = [], options = {}) {
  const limit = options.maxTokens ?? 4096;
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid token limit');
  const exact = new Map(), buckets = new Map(), stored = new Map();
  const match=benchmarkMatcher(benchmarks);
  const totals = Object.fromEntries(kinds.map(k => [k, 0]));
  const vocab = new Set(), pairs = new Set(), lengths = [];
  const bins = ['≤32','33–128','129–512','513–2048','>2048'].map(label => ({label, count:0}));
  let wordCount = 0, pairCount = 0;
  const records = rows.map((row, index) => {
    const line = index + 1, flags = [];
    const pii = piiCategories(row);
    const detail = {
      line, complexity:classifyComplexity(row), id:maskText(row.id || String(line)), kinds:flags, pii:[...pii],
      nearLine:null, similarity:null, benchmarkIndex:null, gram:null,
      inputTokens:estimate(row.instruction) + estimate(row.context), outputTokens:estimate(row.response)
    };
    detail.lengthRatio = detail.inputTokens ? detail.outputTokens / detail.inputTokens : null;
    detail.estimatedTokens = detail.inputTokens + detail.outputTokens;
    lengths.push(detail.estimatedTokens);
    const bucketIndex = [32,128,512,2048].filter(v => detail.estimatedTokens > v).length;
    bins[bucketIndex].count++;
    const text = combineText(row);
    const tokens = words(row.response);
    for (const token of tokens) vocab.add(token);
    for (const pair of grams(tokens, 2)) pairs.add(pair);
    wordCount += tokens.length;
    pairCount += Math.max(0, tokens.length-1);
    if (!norm(row.instruction) || !norm(row.response)) flags.push('missing');
    else {
      const key = contentKey(row);
      if (exact.has(key)) {
        flags.push('exact');
        detail.nearLine = exact.get(key);
        detail.similarity = 1;
      } else {
        exact.set(key, line);
        const shingles = hashShingles(text);
        if (shingles.size >= 12) {
          const bands = signatureBands(shingles);
          const candidates = new Set(bands.flatMap(band => buckets.get(band) || []));
          let best = 0;
          for (const previous of candidates) {
            const score = jaccard(shingles, stored.get(previous));
            if (score >= 0.78 && score > best) {
              detail.nearLine = previous;
              best = score;
            }
          }
          if (best) {
            flags.push('fuzzy');
            detail.similarity = Number(best.toFixed(3));
          }
          for (const band of bands) {
            const list = buckets.get(band) || [];
            if (list.length < 4) {
              list.push(line);
              buckets.set(band, list);
              stored.set(line, shingles);
            }
          }
        }
      }
    }
    const hit=match(row.instruction);
    if (hit) {
      flags.push(hit.kind);
      detail.benchmarkIndex=hit.index;
      detail.gram=hit.gram;
    }
    if (pii.length) flags.push('pii');
    if (/\b(?:idiot|moron|imbecile)\b|蠢货|白痴/iu.test(text)) flags.push('toxicity');
    if (/\b(?:men|women|immigrants)\s+(?:are all|are always|should never)\b|(?:男人|女人|移民)(?:都不配|天生不适合)/iu.test(text)) flags.push('bias');
    if (/\uFFFD|[\u0000-\u0008\u000e-\u001f]/u.test(text)) flags.push('garbled');
    if (detail.estimatedTokens > limit) flags.push('long');
    for (const flag of flags) totals[flag]++;
    return detail;
  });
  lengths.sort((a,b) => a-b);
  const quantile = p => lengths[Math.max(0, Math.ceil(p*lengths.length)-1)] || 0;
  return {ruleVersion, rows:records, totals, stats:{
    distinct1:wordCount ? vocab.size/wordCount : 0, distinct2:pairCount ? pairs.size/pairCount : 0,
    p50:quantile(0.5), p95:quantile(0.95), maxTokens:quantile(1), bins
  }};
}

export function cleanRows(rows, scan, options = {}) {
  if (scan.ruleVersion !== ruleVersion || scan.rows.length !== rows.length) throw Error('Mismatched quality scan');
  const settings = {maskPII:true, removeExact:true, removeGarbled:true, removeLong:false, ...options};
  const surviving = [], changes = [], seen = new Map();
  rows.forEach((row,i) => {
    const entry = scan.rows[i], reasons = [];
    if (settings.removeGarbled && entry.kinds.includes('garbled')) reasons.push('garbled');
    if (settings.removeLong && entry.kinds.includes('long')) reasons.push('long');
    const masked = settings.maskPII && entry.kinds.includes('pii');
    let output = row;
    if (masked) {
      output = {...row};
      for (const field of sensitiveFields) if (typeof output[field] === 'string') output[field] = maskText(output[field]);
    }
    const key = contentKey(output);
    const matchedLine = seen.get(key);
    if (settings.removeExact && matchedLine && norm(output.instruction) && norm(output.response)) reasons.push('exact');
    if (reasons.length) {
      changes.push({line:i+1,id:entry.id,action:'remove',reasons,matchedLine:matchedLine ?? null});
    } else {
      surviving.push(output);
      if (!seen.has(key)) seen.set(key,i+1);
      if (masked) changes.push({line:i+1,id:entry.id,action:'mask',reasons:['pii'],categories:entry.pii});
    }
  });
  return {rows:surviving, changes, ruleVersion};
}

