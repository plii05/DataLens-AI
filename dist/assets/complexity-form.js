import {language} from './locale.js';
import {tiers,tierNames} from './complexity.js';

const en = ()=>language()==='en';
export function complexityGoalFields(limits={}) {
  return '<details class="complexity-goals" style="grid-column:1 / -1"'+(Object.values(limits).some(n=>n>0)?' open':'')+'><summary>'+
    (en()?'Minimum samples by difficulty (optional)':'各难度至少需要多少条（选填）')+'</summary><p class="sub">'+
    (en()?'Set a minimum for each batch in this scenario. Blank or zero turns the requirement off.':'按批次验收这个场景，留空或填 0 表示该难度不限数量。')+
    '</p><div class="twocol">'+tiers.map(tier=>'<label class="field">'+tierNames[tier][en()?1:0]+
      '<input type="number" min="0" max="1000000" step="1" placeholder="0" name="complexity-'+tier+'" value="'+
      (Number.isSafeInteger(limits[tier])?limits[tier]:'')+'"></label>').join('')+'</div></details>';
}

export function readComplexityGoals(form) {
  const out=Object.create(null);
  for (const row of form.querySelectorAll('.goal-row')) {
    const scene=row.querySelector('[name=goal-key]').value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
    const mins={};
    for (const tier of tiers) {
      const n=Number(row.querySelector('[name=complexity-'+tier+']')?.value || 0);
      if (!Number.isSafeInteger(n)||n<0||n>1000000) throw Error(en()?'Enter a whole number from 0 to 1,000,000.':'请填写 0 到 100 万之间的整数。');
      if (n>0) mins[tier]=n;
    }
    if (Object.keys(mins).length) out[scene]=mins;
  }
  return out;
}
