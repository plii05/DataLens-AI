import os
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from datalens.api import app


class ModelPreviewTests(TestCase):
    def test_remote_service_disabled_and_no_request_on_stale_run(self):
        client = TestClient(app)
        with patch.dict(os.environ, DATALENS_MODEL_URL='https://models.example/v1/chat/completions', DATALENS_MODEL='test'):
            self.assertFalse(client.get('/api/model-lab').json()['available'])
            self.assertEqual(client.post('/api/model-lab/judge', json={'run':1,'ids':['v1'],'count':3}).status_code,503)
        with patch.dict(os.environ, DATALENS_MODEL_URL='http://localhost:8080/chat', DATALENS_MODEL='test'), \
             patch('datalens.api.read_workspace', return_value={'workspace':{'revision':2}}):
            self.assertEqual(client.post('/api/model-lab/drafts', json={'run':1,'ids':['v1'],'count':2}).status_code,409)

    def test_inference_uses_only_selected_stored_versions(self):
        client = TestClient(app)
        workspace={'revision':1,'runs':[{'task':{},'ids':['a','b']}],
                   'versions':{'a':{'id':'a'},'b':{'id':'b'}}}
        with patch.dict(os.environ, DATALENS_MODEL_URL='http://127.0.0.1:8080/chat', DATALENS_MODEL='test'), \
             patch('datalens.api.read_workspace', return_value={'workspace':workspace}), \
             patch('datalens.models.drafts', return_value={'drafts':[]}) as drafts:
            reply=client.post('/api/model-lab/drafts',json={'run':1,'ids':['b'],'count':3})
            self.assertEqual(reply.status_code,200)
            drafts.assert_called_once_with({'task':{},'datasets':[{'id':'b'}]},3,allow_remote=False)
