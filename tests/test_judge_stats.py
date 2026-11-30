import unittest
from unittest.mock import patch
from datalens import models
from datalens.judge_stats import Rubric, stratify, verbosity_adjustment

class JudgeSamplingTests(unittest.TestCase):
    def test_strata_repeatability_and_missing_strata_disclosure(self):
        rows=[({'line':i}, {'instruction':'a', 'response':('example '*500 if i==8 else 'short'), 'intent':('b' if i==9 else 'a')}) for i in range(10)]
        selected, strata=stratify(rows,2,42)
        self.assertEqual(selected,stratify(rows,2,42)[0])
        self.assertEqual({r[0]['line'] for r in selected},{8,9})
        self.assertEqual(sum(s['population'] for s in strata),10)
        self.assertEqual(sum(s['sampled']==0 for s in strata),1)
    def test_long_relevant_text_and_repeated_sentences(self):
        self.assertEqual(verbosity_adjustment(' '.join(f'Unique substantive point {i}.' for i in range(30)))[0],0)
        self.assertEqual(verbosity_adjustment('A long sentence repeats itself. A long sentence repeats itself.')[0],1)
    def test_strict_schema_and_adjustment(self):
        scores={d:{'score':5,'reason':'Evidence'} for d in models.DIMENSIONS}
        with self.assertRaises(ValueError): Rubric.model_validate({**scores,'unknown':{}})
        project={'datasets':[{'id':'A','rows':[{'instruction':'?','response':'A phrase repeated without change. A phrase repeated without change.'}]}]}
        with patch('datalens.models.chat',return_value=scores):
            sample=models.judge(project)['records'][0]
        self.assertEqual(sample['raw_scores']['response_depth'],5)
        self.assertEqual(sample['ratings']['response_depth']['score'],4)

class FixedGoldApiTests(unittest.TestCase):
    def test_blind_gold_uses_only_requested_local_rows(self):
        import os
        from fastapi.testclient import TestClient
        from datalens.api import app
        sample={'instruction':'a','context':'','response':'b','intent':'billing'}
        workspace={'revision':1,'runs':[{'ids':['v1']}],'versions':{'v1':{'rows':[sample]*30}}}
        refs=[{'dataset':'v1','line':i+1} for i in range(30)]
        with TestClient(app) as client, patch.dict(os.environ,DATALENS_MODEL_URL='http://localhost:8080/chat',DATALENS_MODEL='fixture'), patch('datalens.api.read_workspace',return_value={'workspace':workspace}), patch('datalens.models.score_selected',return_value={'records':[]}) as score:
            self.assertEqual(client.post('/api/model-lab/gold/score',json={'run':1,'rows':refs}).status_code,200)
            self.assertEqual(len(score.call_args.args[0]),30)
            self.assertFalse(score.call_args.args[1])
            self.assertEqual(client.post('/api/model-lab/gold/score',json={'run':1,'rows':[refs[0]]*30}).status_code,422)
