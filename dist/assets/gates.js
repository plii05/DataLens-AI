import {validComplexityMin} from './complexity.js';
import {tr} from './locale.js';

export function parseGate(text) {
  const invalid = () => { throw Error(tr('无法导入。请选择符合本项目格式的验收模板。')); };
  let gate;
  try { gate = JSON.parse(text); } catch { invalid(); }
  const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
  const map = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!map(gate) || typeof gate.name !== 'string' || !gate.name.trim() || gate.name.length > 100 ||
      !['selection','acceptance'].includes(gate.mode) || !['any','en','zh'].includes(gate.language) ||
      !integer(gate.minRows, 1, 1000000) || !integer(gate.maxOverlap, 0, 100000) ||
      typeof gate.full !== 'boolean' || typeof gate.license !== 'boolean' ||
      !Array.isArray(gate.benchmarks) || !gate.benchmarks.every(v => typeof v === 'string') ||
      !map(gate.goals) || !map(gate.weights)) invalid();
  if (gate.maxPiiRows != null && !integer(gate.maxPiiRows,0,1000000)) invalid();
  if (!validComplexityMin(gate.complexityMin,gate.goals)) invalid();
  const keys = Object.keys(gate.goals);
  if (!keys.length || keys.includes('__review__') || keys.length !== Object.keys(gate.weights).length ||
      !keys.every(k => k.trim() && k.length <= 60 && Object.hasOwn(gate.weights,k) &&
        integer(gate.goals[k],1,1000000) && integer(gate.weights[k],0,100)) ||
      !keys.some(k => gate.weights[k] > 0)) invalid();
  return Object.fromEntries(['name','mode','language','minRows','maxOverlap','full','license','benchmarks','goals','weights',...(gate.complexityMin == null ? [] : ['complexityMin']),...(gate.maxPiiRows == null ? [] : ['maxPiiRows'])].map(k => [k,gate[k]]));
}
