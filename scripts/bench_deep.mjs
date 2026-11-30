// Time the same pure scanner used by the browser, in an isolated Node process.
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import {scanRows} from '../dist/assets/deep-scan.js';

const input = process.argv[2];
if (!input) throw Error('Pass a normalized JSONL path');
const benchmarks = JSON.parse(fs.readFileSync(new URL('../dist/data/gate.json',import.meta.url),'utf8')).benchmarks;
const start = performance.now();
const text = fs.readFileSync(input,'utf8');
const rows = text.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
const parsed = performance.now();
const scan = scanRows(rows,benchmarks);
console.log(JSON.stringify({rule:scan.ruleVersion, node:process.version, inputBytes:Buffer.byteLength(text),
  records:rows.length, benchmarks:benchmarks.length, parseMs:Math.round(parsed-start),
  scanMs:Math.round(performance.now()-parsed), peakRssKiB:process.resourceUsage().maxRSS,
  exact:scan.totals.exact, fuzzy:scan.totals.fuzzy}));
