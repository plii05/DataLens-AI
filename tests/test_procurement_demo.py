import json
import unittest
from collections import Counter
from copy import deepcopy

from datalens.engine import ROOT, analyze, key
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
