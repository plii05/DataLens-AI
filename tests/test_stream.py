import io
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

from datalens.engine import analyze
from datalens.stream import audit, main, parse_record


class StreamAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name)/'batch.jsonl'
        self.task = dict(name='trial', mode='selection', minRows=1, maxOverlap=0, language='en',
                         license=True, full=True, goals={'refund':2}, weights={'refund':1}, benchmarks=['benchmark'])
        self.rows = [dict(instruction=p,response=r,language=lang,intent='refund',id=str(i))
                     for i,(p,r,lang) in enumerate([('hello','world','en'),('Hello','world','en'),
                                                  ('benchmark','ref','en'),('','','en'),('other','yes','zh')])]
        self.path.write_text('\n'.join(map(json.dumps,self.rows)),encoding='utf8')

    def test_engine_parity_and_evidence(self):
        lineage,clean = io.StringIO(),io.StringIO()
        result = audit(self.path,self.task,license_note='declared',lineage=lineage,clean=clean)
        expected = analyze({'id':'B1','key':'B','scope':'full','license':'declared','rows':self.rows},self.task)
        self.assertEqual(result['status'],expected['status'])
        self.assertEqual(result['score'],expected['score'])
        self.assertEqual(result['records']['usable'],len(expected['valid']))
        events = list(map(json.loads,lineage.getvalue().splitlines()))
        self.assertEqual([event['reason'] for event in events],['keep','duplicate','overlap','field','language'])
        self.assertEqual(events[1]['first_line'],1)
        self.assertEqual([json.loads(clean.getvalue())],self.rows[:1])

    def test_repair_is_narrow_and_opt_in(self):
        self.path.write_text(json.dumps(self.rows[0])+',\n{"bad":}'+ '\n',encoding='utf8')
        self.assertEqual(audit(self.path,self.task)['records']['invalid_record'],2)
        res = audit(self.path,self.task,repair=True)
        self.assertEqual((res['records']['invalid_record'],res['records']['keep'],res['records']['repaired']),(1,1,1))

    def test_trailing_comma_repair_preserves_quoted_content(self):
        row, change = parse_record('{"instruction":"x,}","response":"ok", "meta":[1,],}',True)
        self.assertEqual(row,{'instruction':'x,}', 'response':'ok', 'meta':[1]})
        self.assertEqual(change,'removed_trailing_comma')
        for invalid in ['{,}','{"x":1,,}','{"x":,}']:
            with self.assertRaises(ValueError):
                parse_record(invalid,True)

    def test_pii_gate_counts_duplicates_and_removes_sensitive_ids(self):
        row = {**self.rows[0],'id':'demo@example.org'}
        self.path.write_text('\n'.join(map(json.dumps,[row,row])),encoding='utf8')
        lineage, clean = io.StringIO(), io.StringIO()
        result = audit(self.path,{**self.task,'maxPiiRows':1},license_note='declared',lineage=lineage,clean=clean)
        self.assertEqual(result['failures'],['maxPiiRows'])
        self.assertEqual(result['records']['piiRows'],2)
        self.assertNotIn(row['id'],lineage.getvalue())
        self.assertEqual(clean.getvalue(),'')

    def test_token_distribution_and_window_boundaries(self):
        from types import SimpleNamespace
        from datalens.token_stats import TokenStats
        class ToyTokenizer:
            def encode(self,text,add_special_tokens):
                pieces = text.split() + (['[END]'] if add_special_tokens else [])
                return SimpleNamespace(ids=pieces)
        stats = TokenStats(ToyTokenizer(),'fixture','hash',3)
        lineage = io.StringIO()
        res = audit(self.path,self.task,lineage=lineage,token_stats=stats)
        self.assertEqual(res['token_lengths']['rows'],len(self.rows))
        self.assertEqual(res['token_lengths']['max'],3)
        self.assertEqual(res['token_lengths']['over_context_window'],0)
        self.assertEqual(sum(b['rows'] for b in stats.report()['histogram']),len(self.rows))
        self.assertTrue(TokenStats(ToyTokenizer(),'fixture','hash',2).observe(self.rows[0])['over_context_window'])
        self.assertIn('tokens',json.loads(lineage.getvalue().splitlines()[0]))

    @unittest.skipUnless(importlib.util.find_spec('tokenizers'), 'optional local tokenizer runtime')
    def test_real_local_wordlevel_file(self):
        from tokenizers import Tokenizer, models, pre_tokenizers
        from datalens.token_stats import TokenStats
        path = self.path.parent/'tokenizer.json'
        tok = Tokenizer(models.WordLevel({'[UNK]':0, 'hello':1, 'world':2},unk_token='[UNK]'))
        tok.pre_tokenizer = pre_tokenizers.Whitespace()
        tok.enable_truncation(max_length=1)
        tok.save(str(path))
        stats = TokenStats.load(path,1)
        self.assertEqual(stats.observe(self.rows[0]),{'tokens':2,'over_context_window':True})
        self.assertEqual(len(stats.report()['tokenizer_sha256']),64)

    def test_cli_gate_roundtrip_and_immutable_outputs(self):
        gate = self.path.parent/'gate.json'
        gate.write_text(json.dumps(self.task),encoding='utf8')
        exported = self.path.parent/'export.json'
        self.assertEqual(main(['--gate',str(gate),'--export-gate',str(exported)]),0)
        self.assertEqual(json.loads(exported.read_text()),self.task)
        source = self.path.read_bytes()
        self.assertEqual(main([str(self.path),'--gate',str(gate),'--clean',str(self.path)]),2)
        self.assertEqual(self.path.read_bytes(),source)
