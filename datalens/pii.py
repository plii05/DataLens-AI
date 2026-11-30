"""Format-based masking rules shared with the browser quality gate."""
import re

FIELDS = ("id", "instruction", "context", "response", "language", "intent")
PATTERNS = (
    ("KEY", re.compile(r"""\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,})\b""", re.ASCII)),
    ("KEY", re.compile(r"""(?:api[_ -]?key|access[_ -]?token)\s*[:=]\s*["']?[A-Za-z0-9._-]{12,}["']?""", re.ASCII | re.IGNORECASE)),
    ("EMAIL", re.compile(r"""(?<![A-Z0-9._%+-])[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}(?![A-Z0-9-])""", re.ASCII | re.IGNORECASE)),
    ("ID", re.compile(r"""(?<![\dA-Za-z])\d{6}(?:19|20)\d{2}(?:0[1-9]|1[012])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?![\dA-Za-z])""", re.ASCII)),
    ("PHONE", re.compile(r"""(?<!\d)(?:(?:\+?86[- ]?)?1[3-9]\d{9}|(?:\+1[- .]?)?(?:\(\d{3}\)[ .-]?|\d{3}[- .])\d{3}[- .]\d{4})(?!\d)""", re.ASCII)),
)


def mask_text(value, found=None):
    text = str(value or "")
    for category, pattern in PATTERNS:
        text, count = pattern.subn("[" + category + "]", text)
        if count and found is not None:
            found.add(category)
    return text


def pii_categories(row):
    found = set()
    for field in FIELDS:
        mask_text(row.get(field), found)
    return sorted(found)
