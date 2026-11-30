"""Provenance bounds for distinct records, preserving selection order."""
from .engine import key, norm


def row_origin(row):
    value = row.get('is_synthetic', row.get('synthetic'))
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ('true', 'false'):
        return value.strip().lower() == 'true'
    return None


def projected_shares(rows, drafts, limit=20):
    if type(limit) is not int or not 15 <= limit <= 20:
        raise ValueError('Synthetic share limit must be an integer from 15 to 20.')
    counts, seen = {}, set()
    for source, generated in ((rows, False), (drafts, True)):
        for row in source:
            identity = key(row)
            if identity in seen:
                continue
            seen.add(identity)
            scene = norm(row.get('intent')) or 'other'
            bin_ = counts.setdefault(scene, dict(total=0, synthetic=0, unknown=0, added=0))
            origin = True if generated else row_origin(row)
            bin_['total'] += 1
            bin_['synthetic'] += origin is True
            bin_['unknown'] += origin is None
            bin_['added'] += generated
    for bin_ in counts.values():
        total, synthetic, unknown = (bin_[field] for field in ('total','synthetic','unknown'))
        bin_['minimum_share'] = synthetic / total
        bin_['maximum_share'] = (synthetic + unknown) / total
        bin_['status'] = ('above' if 100*synthetic > limit*total else
                          'uncertain' if 100*(synthetic+unknown) > limit*total else 'within')
    return dict(limit_percent=limit, by_intent=counts)
