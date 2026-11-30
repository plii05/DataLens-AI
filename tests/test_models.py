import os
import unittest
from unittest.mock import patch
from datalens import models
from datalens.engine import demo


class ModelAnalysisTests(unittest.TestCase):
    def test_nearest_cites_prior_row_and_benchmark(self):
        try:
            import numpy as np
        except ImportError:
            self.skipTest('Optional NumPy unavailable')
        refs=[{'dataset':'A','line':1},{'dataset':'B','line':3},{'dataset':'A','line':5}]
        dup, leaks=models.nearest(np.array([[1.,0.],[0.,1.],[1.,0.]]),np.array([[0.,1.]]),refs,.95)
        self.assertEqual([(x['row'],x['neighbor']) for x in dup],[(refs[2],refs[0])])
        self.assertEqual([(x['row'],x['benchmark_index']) for x in leaks],[(refs[1],1)])

    @patch.dict(os.environ, {'DATALENS_MODEL_URL':'https://example.com/chat','DATALENS_MODEL':'test'})
    def test_remote_is_opt_in(self):
        with self.assertRaisesRegex(ValueError,'allow-remote'):
            models.chat('s',{},False)

    def test_sample_masks_contact_details(self):
        sample=models.sample_content({'response':'Tell a@b.example or 13800138000 and API_KEY=abcdef12345'})
        self.assertEqual(sample['response'],'Tell [EMAIL] or [PHONE] and [SECRET]')

    @patch.object(models,'chat')
    def test_judge_validates_reasons_and_accepts_unknown_fact(self, chat):
        chat.return_value={d:{'score':None if d=='factual_accuracy' else 3,'reason':'Evidence'} for d in models.DIMENSIONS}
        project={'datasets':[{'id':'A','rows':[{'instruction':'Question','response':'Answer'}]}]}
        result=models.judge(project,5,42,False)
        self.assertEqual(result['records'][0]['row'],{'dataset':'A','line':1})
        chat.return_value['instruction_following']['score']=True
        with self.assertRaises(ValueError):
            models.judge(project,5,42,False)

    @patch.object(models,'chat')
    def test_drafts_stay_bounded_and_deduplicate(self, chat):
        chat.return_value={'drafts':[{'instruction':'Example new question','response':'Example answer'}]*2}
        result=models.drafts(demo(),2,False)
        self.assertEqual(len(result['drafts']),1)
        self.assertEqual(result['drafts'][0]['status'],'draft')
        self.assertGreater(result['gaps'][result['drafts'][0]['intent']],0)
