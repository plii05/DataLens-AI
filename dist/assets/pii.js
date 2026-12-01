export const sensitiveFields = ['id', 'instruction', 'context', 'response', 'language', 'intent'];
const patterns = [
  ['KEY', /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,})\b/g],
  ['KEY', /(?:api[_ -]?key|access[_ -]?token)\s*[:=]\s*["']?[A-Za-z0-9._-]{12,}["']?/gi],
  ['EMAIL', /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}(?![A-Z0-9-])/gi],
  ['ID', /(?<![\dA-Za-z])\d{6}(?:19|20)\d{2}(?:0[1-9]|1[012])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?![\dA-Za-z])/g],
  ['PHONE', /(?<!\d)(?:(?:\+?86[- ]?)?1[3-9]\d{9}|(?:\+1[- .]?)?(?:\(\d{3}\)[ .-]?|\d{3}[- .])\d{3}[- .]\d{4})(?!\d)/g],
];

export function maskText(value, found = new Set()) {
  let result = String(value ?? '');
  for (const [category, pattern] of patterns) {
    result = result.replace(pattern, () => {
      found.add(category);
      return '[' + category + ']';
    });
  }
  return result;
}


export function piiCategories(row) {
  const found = new Set();
  for (const field of sensitiveFields) maskText(row[field], found);
  return [...found].sort();
}
