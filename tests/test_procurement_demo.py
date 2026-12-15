import json
import subprocess
import unittest
from collections import Counter
from copy import deepcopy

from datalens.engine import ROOT, analyze, combine, key
from datalens.pii import mask_text


class ProcurementDemoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        scenario = json.loads((ROOT / 'dist/data/procurement-demo.json').read_text())
        cls.task = scenario['task']
        cls.a, cls.b, cls.c = scenario['datasets']
        cls.history = cls.task['procurement']['history']['rows']

    def test_budget_batch_reuses_content_and_leaks_three_benchmark_prompts(self):
        previous = {key(row) for row in self.history}
        self.assertEqual(sum(key(row) in previous for row in self.a['rows']), 14)
        self.assertEqual(len(self.a['rows']), 20)
        result = analyze(self.a, self.task)
        self.assertEqual((result['status'], result['hitPrompts'], result['excluded']['overlap']), ('block',3,3))
        self.assertEqual(result['excluded']['duplicate'], 0)

    def test_logistics_batch_covers_eighty_percent_after_masking(self):
        previous = {key(row) for row in self.history}
        gap = self.task['goals']['shipping'] - sum(row['intent']=='shipping' for row in self.history)
        batch = deepcopy(self.b)
        initial = analyze(batch, self.task)
        self.assertEqual((initial['status'],initial['excluded']['pii']), ('block',1))
        for row in batch['rows']:
            row['response'] = mask_text(row['response'])
        self.assertEqual(analyze(batch,self.task)['status'], 'pass')
        unique = {key(row) for row in batch['rows'] if row['intent']=='shipping'} - previous
        self.assertEqual((len(unique),gap),(8,10))

    def test_specialist_batch_has_highest_unit_price_and_fills_remaining_account_gap(self):
        quotes = self.task['procurement']['quotes']
        unit = [quotes[d['id']]/len(d['rows']) for d in (self.a,self.b,self.c)]
        self.assertEqual(unit,sorted(unit))
        self.assertEqual(analyze(self.c,self.task)['status'], 'pass')
        self.assertEqual(Counter(row['intent'] for row in self.c['rows']),{'account':6})
        self.assertEqual(sum(row['intent']=='account' for row in self.history)+6,self.task['goals']['account'])

    def test_net_new_and_trainable_counts_match_browser(self):
        task, batch = deepcopy(self.task), deepcopy(self.c)
        task['benchmarks'].append('甲乙丙丁戊己庚辛壬癸子丑寅')
        task['maxPiiRows'] = None
        batch['rows'][0]['instruction'] = 'Related ' + task['benchmarks'][0]
        batch['rows'][1]['instruction'] = '测试' + task['benchmarks'][-1]
        batch['rows'][2]['response'] = 'sample@example.com'
        batch['rows'][3]['intent'] = '__review__'
        result = analyze(batch, task)
        self.assertEqual(result['status'], 'pass')
        actual = combine([batch['id']], [batch], [result], task)
        self.assertEqual(actual['steps'][0]['added'], 6)
        self.assertEqual(actual['training']['net_new'], 2)
        script = """import fs from 'node:fs';
        import {analyze,portfolio} from './dist/assets/engine.js';
        const {task,batch}=JSON.parse(fs.readFileSync(0,'utf8'));
        console.log(JSON.stringify(portfolio([batch.id],[batch],[analyze(batch,task)],task)));"""
        expected = subprocess.check_output(['node','--input-type=module','-e',script],cwd=ROOT,
                                           input=json.dumps(dict(task=task,batch=batch)).encode())
        self.assertEqual(actual, json.loads(expected))
