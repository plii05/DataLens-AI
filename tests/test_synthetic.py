import unittest
from unittest.mock import patch
from datalens.models import drafts
from datalens.engine import demo
from datalens.synthetic import projected_shares


class ProvenanceTests(unittest.TestCase):
    def test_unknown_rows_give_interval(self):
        rows=[dict(instruction=str(i), response='a', intent='x') for i in range(4)]
        rows[0]['is_synthetic']=True
        for r in rows[1:3]:
            r['is_synthetic']=False
        out=projected_shares(rows,[rows[1]],20)['by_intent']['x']
        self.assertEqual((out['total'],out['added'],out['minimum_share'],out['maximum_share']), (4,0,.25,.5))
        self.assertEqual(out['status'],'above')
        rows[0]['is_synthetic']=False
        self.assertEqual(projected_shares(rows,[])['by_intent']['x']['status'],'uncertain')

    @patch('datalens.models.chat')
    def test_model_draft_exports_provenance(self, mock):
        mock.return_value={'drafts':[{'instruction':'unique generated example','response':'answer'}]}
        data=drafts(demo(),1,False)
        self.assertIs(data['drafts'][0]['is_synthetic'],True)
        self.assertEqual(sum(s['added'] for s in data['projected_mix']['by_intent'].values()),1)
