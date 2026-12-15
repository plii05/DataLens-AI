"""Check a workbench training ZIP in place. Checksums are not signatures."""
import hashlib
import json
import math
import re
import unicodedata
from collections import Counter
from zipfile import BadZipFile, ZipFile

FILES = {'manifest.json', 'dataset_manifest.json', 'train.jsonl', 'val.jsonl', 'lineage.jsonl'}
# Same whitespace set as JavaScript String.trim and /\s+/u, including the BOM.
SPACE = re.compile(r'[\t-\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+')


class VerificationError(ValueError):
    """An error that can be displayed without showing the original training text."""


def require(ok, reason):
    if not ok:
        raise VerificationError(reason)


def check_hashes(archive):
    names = archive.namelist()
    require('checksums.sha256' in names, '缺少 checksums.sha256，请通过 HTTPS 或 localhost 重新导出')
    require(len(names) == len(FILES) + 1 and set(names) == FILES | {'checksums.sha256'}, '文件缺失、重复或多余')
    require(archive.getinfo('checksums.sha256').file_size <= 1024, '校验清单长度异常')
    seen = set()
    for line in archive.read('checksums.sha256').decode().splitlines():
        digest, _, name = line.partition('  ')
        require(name in FILES and name not in seen, '校验清单中的文件名无效或重复')
        with archive.open(name) as stream:
            checksum = hashlib.sha256()
            for block in iter(lambda: stream.read(1048576), b''):
                checksum.update(block)
            require(checksum.hexdigest() == digest, f'{name} 的 SHA-256 不匹配')
        seen.add(name)
    require(seen == FILES, '校验清单不完整')


def prompt(row, fmt, length):
    require(type(length) is int and length > 0, '指令长度无效')
    if fmt == 'Alpaca':
        user, answer = row['instruction'], row['output']
        require(isinstance(row['input'], str) and len(user) == length, 'Alpaca 输入或指令长度无效')
    else:
        chat = fmt == 'ChatML'
        roles, field = ('role', 'content') if chat else ('from', 'value')
        a, b = row['messages' if chat else 'conversations']
        require((a[roles], b[roles]) == (('user', 'assistant') if chat else ('human', 'gpt')), '对话角色无效')
        user, answer = a[field], b[field]
        if 'instruction_chars' in row:
            require(type(row['instruction_chars']) is int and row['instruction_chars'] == length,
                    f'{fmt} 指令边界与血缘不一致')
        require(len(user) == length or user[length:].startswith('\n\n'), '上下文边界无效')
    require(isinstance(user, str) and isinstance(answer, str) and answer.strip(), '训练记录缺少文本')
    key = SPACE.sub(' ', unicodedata.normalize('NFKC', user[:length]).lower()).strip(' ')
    require(key, '空指令')
    return key


def check_receipt(receipt, selection, delivered, owned):
    if receipt is None:
        return
    batches = receipt['batches']
    require([b['id'] for b in batches] == selection, '采购批次与所选版本不一致')
    require(owned <= receipt['owned'] and sum(b['net_new'] for b in batches) == receipt['net_new'], '采购净增数量不一致')
    for b in batches:
        require(delivered[(b['id'], b['version'])] <= b['net_new'], '交付数量超过采购净增')
        quote = b['quote']
        if quote is None:
            require(b['amount'] is None, '缺少报价时不能声明采购金额')
            continue
        if quote['mode'] == 'package':
            due = quote['price']
        else:
            require(quote['mode'] == 'increment' and quote['tiers'], '计价方式无效')
            due, start = 0, 1
            tiers = quote['tiers']
            for i, tier in enumerate(tiers):
                end = tiers[i+1]['from'] - 1 if i+1 < len(tiers) else b['net_new']
                require(tier['from'] == start and tier['rate'] >= 0 and
                        (i+1 == len(tiers) or end >= start), '阶梯价格无效')
                due += max(0, min(end, b['net_new']) - start + 1) * tier['rate']
                start = end + 1
        require(math.isclose(due, b['amount'], abs_tol=1e-9), '批次结算金额与报价不符')
    amounts = [b['amount'] for b in batches]
    total = receipt['total_cost']
    if None in amounts:
        require(total is None, '报价缺失时不能声明总价')
    else:
        require(all(math.isfinite(x) and x >= 0 for x in amounts)
                and math.isclose(sum(amounts), total, abs_tol=1e-9), '采购总价不一致')


def check_quarantine(manifest, old):
    filters = manifest['export_filters']
    if 'benchmark_policy' not in filters and 'review' not in old and 'benchmark_review' not in filters:
        return set()  # Legacy exports do not have a quarantine ledger.
    require(filters.get('benchmark_policy') == 'exclude_exact_and_13gram', '评测隔离策略无效')
    review = filters['benchmark_review']
    require(review == old.get('review', []), '评测隔离清单不一致')
    origins, counts = set(), Counter()
    for r in review:
        key = (r['dataset'], r['version'], r['line'])
        require(type(r['line']) is int and r['line'] > 0 and key not in origins, '评测隔离行号无效或重复')
        require(r['kind'] in ('benchmark', 'ngram') and type(r['benchmark']) is int
                and 1 <= r['benchmark'] <= manifest['acceptance']['benchmark_count'], '评测引用无效')
        origins.add(key)
        counts[r['kind']] += 1
    for kind in ('benchmark', 'ngram'):
        require(counts[kind] == filters['excluded_rows'].get(kind, 0), '评测隔离数量与清单不一致')
    return origins


def check_records(archive):
    m = json.loads(archive.read('dataset_manifest.json'))
    old = json.loads(archive.read('manifest.json'))
    fmt, selection = m['format'], m['selected_versions']
    require(m['schema'] == 'datalens-dataset/1' and old['schema'] == 'datalens-training/1', '清单版本不支持')
    require(fmt in ('ChatML', 'ShareGPT', 'Alpaca') and old['format'] == fmt, '格式声明不一致')
    require(selection == old['selection'] and m['purchase'] == old['purchase'] and m['run'] == old['run'], '采购清单不一致')
    versions = {b['id']: b['version'] for b in (m['purchase'] or {}).get('batches', [])}
    counts, scenes, delivered = Counter(), Counter(), Counter()
    groups, sources = {}, set()
    quarantine = check_quarantine(m, old)
    owned = 0
    with archive.open('lineage.jsonl') as lineage:
        for split in ('train', 'val'):
            with archive.open(split + '.jsonl') as rows:
                for n, raw in enumerate(rows, 1):
                    meta = json.loads(lineage.readline())
                    where = f'{split} #{n}'
                    require(meta['split'] == split and meta['line'] == n, where + ' 血缘行号错误')
                    source, scene = meta['source'], meta['scene']
                    batch, version, line = source['dataset'], source['version'], source['line']
                    baseline = source.get('baseline', False)
                    origin = (baseline, batch, version, line)
                    require(type(line) is int and line > 0 and origin not in sources, where + ' 来源行号错误或重复')
                    require((batch, version, line) not in quarantine, where + ' 包含已隔离评测记录')
                    sources.add(origin)
                    if baseline:
                        require(m['baseline'] == {'id': batch, 'version': version}, where + ' 历史库不一致')
                        owned += 1
                    else:
                        require(batch in selection and versions.get(batch, version) == version, where + ' 批次版本不一致')
                        delivered[(batch, version)] += 1
                    require(source['is_synthetic'] is meta['is_synthetic'], where + ' 合成标记不一致')
                    if split == 'val':
                        require(meta['is_synthetic'] is False and scene != '__review__', where + ' 验证集来源未确认')
                    key = prompt(json.loads(raw), fmt, meta['instruction_chars'])
                    require(groups.setdefault(key, split) == split, where + ' 指令跨训练集和验证集重复')
                    counts[split] += 1
                    scenes[scene] += 1
        require(not lineage.readline(), '存在多余的血缘记录')
    require(counts['train'] > 0 and counts['train'] >= counts['val'] and len(groups) == old['promptGroups'], '指令分组或切分比例错误')
    require(counts['train'] == m['split']['train_rows'] == old['train']
            and counts['val'] == m['split']['validation_rows'] == old['val'], '切分数量不一致')
    require(Counter(m['sampling']['selected_counts']) == scenes == Counter(old['sceneCounts']), '场景计数不一致')
    gaps = {k: max(0, target - scenes[k]) for k, target in m['acceptance']['scene_targets'].items()}
    require(m['delivery'] == dict(owned=owned, net_new=delivered.total(), remaining_gaps=gaps), '实际交付与清单不一致')
    check_receipt(m['purchase'], selection, delivered, owned)
    return dict(format=fmt, train=counts['train'], validation=counts['val'], prompt_groups=len(groups),
                owned=owned, net_new=delivered.total(), verified_files=len(FILES))


def verify(path):
    try:
        with ZipFile(path) as archive:
            check_hashes(archive)
            return check_records(archive)
    except VerificationError:
        raise
    except (OSError, BadZipFile, KeyError, TypeError, ValueError, RuntimeError, AttributeError, OverflowError, EOFError) as exc:
        raise VerificationError('压缩包、JSON 或字段格式无效') from exc
