import rules from '../data/complexity-rules.json' with {type:'json'};

export const tiers = Object.keys(rules.aliases);
export const tierNames = {
  basic:['基础问答','Basic Q&A'],
  reasoning:['多条件推理','Multi-condition reasoning'],
  correction:['异常纠偏','Exception handling']
};
const ruleset = Object.fromEntries(['exception','conditional','alternative','sequence','combination','dialogue']
  .map(key => [key,new RegExp(rules[key],'iu')]));
const aliases = new Map(Object.entries(rules.aliases).flatMap(([key,names])=>names.map(name=>[name,key])));

export function suppliedTier(value) {
  return typeof value==='string'?aliases.get(value.normalize('NFKC').trim().toLowerCase()):undefined;
}

export function classifyComplexity(row) {
  const declared = suppliedTier(row.complexity ?? row.difficulty);
  if (declared) return {tier:declared,source:'provided',reason:'label'};
  const context = String(row.context || '').normalize('NFKC');
  const text = [row.instruction,context].join('\n').normalize('NFKC');
  if (ruleset.exception.test(text)) return {tier:'correction',source:'rule',reason:'exception'};
  if (ruleset.dialogue.test(context)) return {tier:'reasoning',source:'rule',reason:'dialogue'};
  const signals = ['conditional','alternative','sequence','combination'].filter(k=>ruleset[k].test(text));
  if (signals.length>=2) return {tier:'reasoning',source:'rule',reason:'conditions'};
  return {tier:'basic',source:'rule',reason:'default'};
}

export function countTier(counts,scene,tier) {
  if (!Object.hasOwn(counts,scene)) counts[scene] = {basic:0,reasoning:0,correction:0};
  counts[scene][tier]++;
}

export function validComplexityMin(limits,goals) {
  if (limits==null) return true;
  const map = v => v && typeof v==='object' && !Array.isArray(v);
  return map(limits) && Object.entries(limits).every(([scene,mins])=>Object.hasOwn(goals,scene) && map(mins) &&
    Object.entries(mins).every(([tier,n])=>tiers.includes(tier) && Number.isSafeInteger(n) && n>=0 && n<=1000000));
}
