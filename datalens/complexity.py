"""Explainable bilingual sample complexity labels used by both acceptance engines."""
import json
from pathlib import Path
import re
import unicodedata

_RULES = json.loads((Path(__file__).resolve().parents[1] / 'dist/data/complexity-rules.json').read_text(encoding='utf-8'))
TIERS = tuple(_RULES['aliases'])
NAMES = dict(zip(TIERS, ('基础问答', '多条件推理', '异常纠偏')))
_ALIASES = {name: tier for tier, names in _RULES['aliases'].items() for name in names}
_PATTERNS = {k: re.compile(_RULES[k], re.IGNORECASE) for k in ('exception','conditional','alternative','sequence','combination','dialogue')}

def classify_complexity(row):
    label = row.get('complexity') or row.get('difficulty')
    if isinstance(label, str):
        explicit = _ALIASES.get(unicodedata.normalize('NFKC', label).strip().lower())
        if explicit:
            return explicit, 'provided', 'label'
    context = unicodedata.normalize('NFKC', row.get('context') or '')
    text = unicodedata.normalize('NFKC', row.get('instruction') or '') + '\n' + context
    if _PATTERNS['exception'].search(text):
        return 'correction', 'rule', 'exception'
    if _PATTERNS['dialogue'].search(context):
        return 'reasoning', 'rule', 'dialogue'
    if sum(bool(_PATTERNS[k].search(text)) for k in ('conditional','alternative','sequence','combination')) >= 2:
        return 'reasoning', 'rule', 'conditions'
    return 'basic', 'rule', 'default'

def count_tier(counts, scene, tier):
    counts.setdefault(scene, dict.fromkeys(TIERS, 0))[tier] += 1
