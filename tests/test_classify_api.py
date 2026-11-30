import os
import tempfile
import unittest
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient

from datalens.classify_api import router


class ClassifyTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        self.client = TestClient(app)
        self.payload = {'texts':['Where is my parcel?'], 'labels':[
            {'label':'shipping','text':'shipping delivery'}, {'label':'refund','text':'money back'}]}

    def test_model_unavailable_is_explicit(self):
        with patch.dict(os.environ, {'DATALENS_EMBEDDING_MODEL':''}):
            self.assertEqual(self.client.post('/api/classification',json=self.payload).status_code,503)
            self.assertEqual(self.client.post('/api/classification',json=self.payload,headers={'Origin':'https://elsewhere.test'}).status_code,403)

    def test_endpoint_reports_semantic_cosines(self):
        try:
            import numpy as np
        except ImportError:
            self.skipTest('Optional NumPy unavailable')
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ,{'DATALENS_EMBEDDING_MODEL':folder}), patch('datalens.classify_api.encoder') as encoder:
            encoder.return_value.encode.return_value=np.array([[1.,0.],[0.,1.],[.8,.6]])
            result=self.client.post('/api/classification',json=self.payload)
            self.assertEqual(result.status_code,200)
            self.assertEqual(result.json()['scores'][0],[{'label':'shipping','score':.8},{'label':'refund','score':.6}])
