"""Independent, reproducible implementation of the published browser decision rules."""
from collections import Counter
import json
import math
import re
import unicodedata
from pathlib import Path
from .complexity import NAMES, classify_complexity, count_tier
from .pii import mask_text, pii_categories

ROOT = Path(__file__).resolve().parents[1]
def norm(value):
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', str(value or '')).strip().lower())
def key(row):
    return tuple(norm(row.get(k)) for k in ('instruction', 'context', 'response'))
def demo():
    return json.loads((ROOT/'dist/data/demo.json').read_text(encoding='utf-8'))
def analyze(dataset, task):
    benchmarks = {norm(x) for x in task['benchmarks']} - {''}
    seen, issues, valid, matches = {}, [], [], set()
    counts = Counter()
    complexity_counts = {}
    excluded = dict.fromkeys(['field', 'language', 'duplicate', 'overlap'], 0)
    pii_limit = task.get('maxPiiRows')
    if pii_limit is not None:
        if type(pii_limit) is not int or not 0 <= pii_limit <= 2**53-1:
            raise ValueError('Invalid maxPiiRows')
        excluded['pii'] = 0
    fields = langs = 0
    for line, row in enumerate(dataset['rows'], 1):
        def issue(kind, detail):
            excluded[kind] += 1
            issues.append(dict(kind=kind, line=line, id=record_id, detail=detail))
        record_id = row.get('id') or str(line)
        categories = []
        if pii_limit is not None:
            record_id = mask_text(record_id)
            categories = pii_categories(row)
            if categories:
                issue('pii', '敏感类别：' + '、'.join(categories))
        if not norm(row.get('instruction')) or not norm(row.get('response')):
            issue('field','缺少指令或回答')
            continue
        fields += 1
        if task['language'] != 'any' and norm(row.get('language')) != task['language']:
            issue('language', '记录语言：'+(row.get('language') or '未知'))
            continue
        langs += 1
        content = key(row)
        if content in seen:
            issue('duplicate',f'与第 {seen[content]} 条内容相同')
            continue
        seen[content] = line
        valid.append(line-1)
        counts[norm(row.get('intent')) or 'other'] += 1
        if content[0] not in benchmarks and not categories:
            count_tier(complexity_counts, norm(row.get('intent')) or 'other', classify_complexity(row)[0])
        if content[0] in benchmarks:
            matches.add(content[0])
            issue('overlap','规范化指令与指定评测集完全一致')
    failures, unknown, deviations = [], [], []
    for scene, limits in (task.get('complexityMin') or {}).items():
        for tier, minimum in limits.items():
            n = complexity_counts.get(scene, {}).get(tier,0)
            if n < minimum:
                (unknown if dataset['scope']=='preview' else deviations).append(f'{scene} · {NAMES[tier]}：{n} 条，最低要求 {minimum} 条')
    if pii_limit is not None and excluded['pii'] > pii_limit:
        failures.append(f"敏感信息 {excluded['pii']} 条，上限 {pii_limit} 条")
    if excluded['overlap'] > task['maxOverlap']:
        failures.append(f"评测重合 {excluded['overlap']} 条，上限 {task['maxOverlap']} 条")
    if len(valid) < task['minRows']:
        target = unknown if dataset['scope']=='preview' else failures
        target.append(f"当前可用样本 {len(valid)} 条，最低要求 {task['minRows']} 条")
    if task['full'] and dataset['scope'] != 'full': unknown.append('仅提供预览，需补交完整文件')
    if task['license'] and not dataset.get('license','').strip(): unknown.append('缺少授权说明，需补充来源材料')
    if not benchmarks: unknown.append('未指定评测集，重合情况待核实')
    for scene, goal in task["goals"].items():
        count = counts.get(scene, 0)
        if 0 < count < goal:
            deviations.append(f"{scene} {count} / {goal}")
    weights = task['weights']
    total = sum(weights.values())
    score = math.floor(100 * sum(weights[k]*min(counts[k]/n,1) for k,n in task['goals'].items())/total+.5) if total else 0
    return dict(id=dataset['id'],key=dataset['key'],stages=[len(dataset['rows']),fields,langs,len(valid)],
                issues=issues,excluded=excluded,valid=valid,counts=dict(counts),complexityCounts=complexity_counts,hitPrompts=len(matches),
                failures=failures,deviations=deviations,unknown=unknown,status='block' if failures else 'review' if unknown else 'pass',score=score)


def _grams(text):
    """Match the workbench's word windows, counting individual Han characters."""
    tokens, word = [], []
    for ch in text:
        category = unicodedata.category(ch)[0]
        han = unicodedata.name(ch, '').startswith(('CJK UNIFIED IDEOGRAPH', 'CJK COMPATIBILITY IDEOGRAPH',
                                                   'IDEOGRAPHIC NUMBER ZERO', 'IDEOGRAPHIC ITERATION MARK'))
        if not han and category in 'LMN':
            word.append(ch)
            continue
        if word:
            tokens.append(''.join(word))
            word.clear()
        if han:
            tokens.append(ch)
    if word:
        tokens.append(''.join(word))
    for i in range(len(tokens)-12):
        yield tuple(tokens[i:i+13])


def _trainable(task):
    benchmarks = {norm(p) for p in task.get('benchmarks', [])} - {''}
    fragments = {g for prompt in benchmarks for g in _grams(prompt)}
    language = norm(task.get('language'))

    def check(row, content):
        prompt, _, response = content
        return (bool(prompt and response) and prompt not in benchmarks
                and not (fragments and any(g in fragments for g in _grams(prompt)))
                and norm(row.get('intent')) != '__review__'
                and (language in ('', 'any') or norm(row.get('language')) == language)
                and not pii_categories(row))
    return check


def combine(ids, datasets, results, task):
    check = _trainable(task)
    usable = Counter()
    training = dict(owned=0, net_new=0)

    by_id={d['id']:d for d in datasets}
    summary={r['id']:r for r in results}
    seen, counts, steps=set(),Counter(),[]
    for row in (task.get('procurement') or {}).get('history',{}).get('rows',[]):
        content=key(row)
        if content not in seen:
            seen.add(content)
            category = norm(row.get('intent')) or 'other'
            counts[category] += 1
            if check(row, content):
                training['owned'] += 1
                usable[category] += 1
    for i in ids:
        if i not in by_id or summary[i]['status']!='pass': continue
        d,m=by_id[i],summary[i]
        added=Counter()
        for idx in m['valid']:
            row=d['rows'][idx]
            content=key(row)
            if content not in seen:
                seen.add(content)
                category=norm(row.get('intent')) or 'other'
                counts[category]+=1
                added[category]+=1
                if check(row, content):
                    training['net_new'] += 1
                    usable[category] += 1
        num=sum(added.values())
        steps.append(dict(id=i,key=d['key'],added=num,overlap=len(m['valid'])-num,byIntent=dict(added)))
    def gaps(tally):
        return {k: max(0, v-tally[k]) for k, v in task['goals'].items()}
    training.update(counts=dict(usable), gaps=gaps(usable))
    return dict(total=len(seen), counts=dict(counts), steps=steps, gaps=gaps(counts), training=training)

def evaluate(data):
    results=[analyze(d,data['task']) for d in data['datasets']]
    order=sorted(results,key=lambda r:({'pass':0,'review':1,'block':2}[r['status']],-r['score'],r['key']))
    selected=[r['id'] for r in order if r['status']=='pass']
    return dict(task=data['task'],results=order,portfolio=combine(selected,data['datasets'],results,data['task']))
