"""Stream a normalized SFT JSONL batch through the DataLens acceptance rules."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
from collections import Counter
from contextlib import ExitStack, closing, contextmanager

from .complexity import classify_complexity, count_tier
from .engine import ROOT, key, norm

RULES = 'stream-1.2'
MAX_LINE = 16 * 1024 * 1024
DEFAULT_GATE = ROOT / 'dist/data/gate.json'


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


@contextmanager
def new_output(path):
    """Publish a completed file atomically, without overwriting another run."""
    if path is None:
        yield None
        return
    handle = tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False)
    try:
        with handle:
            yield handle
        os.link(handle.name, path)
    finally:
        Path(handle.name).unlink(missing_ok=True)


def strip_trailing_commas(text):
    """Remove only separators following a JSON value, outside quoted strings."""
    out = []
    quoted = escaped = False
    previous = ''
    for pos, char in enumerate(text):
        if quoted:
            if escaped:
                escaped = False
            elif char == chr(92):
                escaped = True
            elif char == '"':
                quoted = False
        elif char == '"':
            quoted = True
        elif char == ',' and previous and previous not in '{[,:':
            end = pos + 1
            while end < len(text) and text[end].isspace():
                end += 1
            if end == len(text) or text[end] in '}]':
                previous = ','
                continue
        if not char.isspace():
            previous = char
        out.append(char)
    return ''.join(out)


def parse_record(raw, repair):
    try:
        value = json.loads(raw)
        change = None
    except json.JSONDecodeError:
        if not repair:
            raise
        value = json.loads(strip_trailing_commas(raw))
        change = 'removed_trailing_comma'
    if not isinstance(value, dict):
        raise ValueError('expected_object')
    for field in ('instruction', 'response', 'context', 'language', 'intent'):
        if field in value and not isinstance(value[field], str):
            raise ValueError('invalid_field_type')
    return value, change


def audit(path, task, scope='full', license_note='', lineage=None, clean=None, repair=False, token_stats=None):
    pii_limit = task.get('maxPiiRows')
    if pii_limit is not None:
        from .pii import pii_categories
    checks = Counter()
    categories = Counter()
    difficulty = {}
    benchmarks = {norm(p) for p in task['benchmarks']} - {''}
    source_hash = hashlib.sha256()
    gate_hash = hashlib.sha256(encode(task).encode()).hexdigest()
    kept_hash = hashlib.sha256()
    with tempfile.TemporaryDirectory(prefix='datalens-') as temp, closing(sqlite3.connect(Path(temp)/'seen.db')) as index, path.open('rb') as source:
        index.execute('PRAGMA cache_size = -4096')
        index.execute('CREATE TABLE seen (digest BLOB PRIMARY KEY, line INTEGER) WITHOUT ROWID')
        for n, raw in enumerate(iter(lambda: source.readline(MAX_LINE+1), b''), 1):
            if len(raw) > MAX_LINE:
                raise ValueError(f'line {n} exceeds the 16 MiB record limit')
            source_hash.update(raw)
            if not raw.strip():
                continue
            checks['raw'] += 1
            event = {'line': n, 'rules': RULES, 'gate_sha256': gate_hash}
            try:
                row, change = parse_record(raw.decode('utf-8-sig' if n==1 else 'utf-8'), repair)
            except (ValueError, RecursionError):
                row, change = None, None
            if change:
                event['repair'] = change
                checks['repaired'] += 1
            if row is not None and isinstance(row.get('id'), (int, str)):
                event['id'] = row['id']
            if row is not None and token_stats is not None:
                event.update(token_stats.observe(row))
            pii = pii_categories(row) if pii_limit is not None and row is not None else []
            if pii:
                checks['piiRows'] += 1
                event['pii_categories'] = pii
                event.pop('id', None)
            if row is None:
                reason = 'invalid_record'
            elif not norm(row.get('instruction')) or not norm(row.get('response')):
                reason = 'field'
            elif task['language'] != 'any' and norm(row.get('language')) != task['language']:
                reason = 'language'
            else:
                content = key(row)
                digest = hashlib.sha256(encode(content).encode()).digest()
                added = index.execute('INSERT OR IGNORE INTO seen VALUES (?,?)', (digest,n)).rowcount
                if not added:
                    reason = 'duplicate'
                    event['first_line'] = index.execute('SELECT line FROM seen WHERE digest=?', (digest,)).fetchone()[0]
                else:
                    checks['usable'] += 1
                    category = norm(row.get('intent')) or 'other'
                    if category in task['goals']:
                        categories[category] += 1
                    reason = 'overlap' if content[0] in benchmarks else 'keep'
            if reason == 'keep' and not pii and (category in task['goals']):
                tier, label_source, _ = classify_complexity(row)
                count_tier(difficulty,category,tier)
                event.update(complexity=tier,complexity_source=label_source)
            if pii and reason == 'keep':
                reason = 'pii'
            event['action'] = 'keep' if reason=='keep' else 'exclude'
            event['reason'] = reason
            checks[reason] += 1
            if reason == 'keep':
                output = encode(row) + '\n'
                kept_hash.update(output.encode())
                if clean is not None:
                    clean.write(output)
            if lineage is not None:
                lineage.write(encode(event)+'\n')
    failures, unknown = [], []
    for scene, limits in (task.get('complexityMin') or {}).items():
        for tier, minimum in limits.items():
            if difficulty.get(scene,{}).get(tier,0)<minimum:
                (unknown if scope=='preview' else failures).append(f'complexityMin:{scene}:{tier}')
    if pii_limit is not None and checks['piiRows'] > pii_limit:
        failures.append('maxPiiRows')
    if checks['invalid_record']:
        failures.append('invalid_record')
    if checks['overlap'] > task['maxOverlap']:
        failures.append('maxOverlap')
    if checks['usable'] < task['minRows']:
        (unknown if scope=='preview' else failures).append('minRows')
    if not benchmarks:
        unknown.append('benchmarks')
    if task['full'] and scope!='full':
        unknown.append('full')
    if task['license'] and not license_note.strip():
        unknown.append('license')
    goals, weights = task['goals'], task['weights']
    score = math.floor(100*sum(weights[k]*min(categories[k]/v,1) for k,v in goals.items())/sum(weights.values())+.5)
    return {'status': 'block' if failures else 'review' if unknown else 'pass',
            'rules': RULES, 'gate_sha256': gate_hash, 'source_sha256': source_hash.hexdigest(),
            'clean_sha256': kept_hash.hexdigest(), 'records': dict(checks), 'complexityCounts': difficulty, 'score': score,
            'coverage': {k: categories[k] for k in goals}, 'failures': failures, 'unknown': unknown,
            'scope': scope, 'license': license_note,
            **({'token_lengths': token_stats.report()} if token_stats is not None else {})}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', nargs='?', type=Path)
    parser.add_argument('--gate', type=Path, default=DEFAULT_GATE)
    parser.add_argument('--export-gate', type=Path)
    parser.add_argument('--scope', choices=('full','preview'), default='full')
    parser.add_argument('--license-note', default='')
    parser.add_argument('--lineage', type=Path)
    parser.add_argument('--clean', type=Path)
    parser.add_argument('--repair', action='store_true', help='repair trailing commas outside quoted strings')
    parser.add_argument('--tokenizer', type=Path, help='local Hugging Face tokenizer.json')
    parser.add_argument('--context-window', type=int, help='flag serialized records exceeding this token count')
    args = parser.parse_args(argv)
    if args.context_window is not None and (args.context_window < 1 or args.tokenizer is None):
        parser.error('--context-window needs a positive token limit and --tokenizer')
    try:
        from .api import Task
        task = Task.model_validate_json(args.gate.read_text(encoding='utf-8'), strict=True).model_dump(exclude_none=True)
        if args.export_gate:
            with new_output(args.export_gate) as out:
                out.write(json.dumps(task, ensure_ascii=False, indent=2)+'\n')
        if not args.input:
            if not args.export_gate:
                parser.error('provide an input JSONL file or --export-gate')
            return 0
        targets = [p.resolve() for p in (args.clean,args.lineage) if p]
        if len(set(targets))!=len(targets) or any(p.exists() for p in targets):
            raise ValueError('use separate, new files for clean output and lineage')
        token_stats = None
        if args.tokenizer:
            from .token_stats import TokenStats
            token_stats = TokenStats.load(args.tokenizer, args.context_window)
        with ExitStack() as stack:
            lineage = stack.enter_context(new_output(args.lineage))
            clean = stack.enter_context(new_output(args.clean))
            result = audit(args.input,task,args.scope,args.license_note,lineage,clean,args.repair,token_stats)
        print(encode(result))
        return {'pass':0,'block':1,'review':3}[result['status']]
    except (OSError, ValueError, sqlite3.Error) as exc:
        print(str(exc), file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
