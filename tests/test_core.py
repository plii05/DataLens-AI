import io
import json
import os
import subprocess
import tempfile
import unittest
import warnings
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from datalens.engine import ROOT,analyze,demo,evaluate
from datalens.experiment import experiments
from datalens.assistant import classify
from datalens.api import app
from fastapi.testclient import TestClient

class EngineTests(unittest.TestCase):
    def test_every_browser_measure_matches_python(self):
        script="""import fs from 'node:fs';import {analyze,portfolio,ordered} from './dist/assets/engine.js';
        const {task,datasets}=JSON.parse(fs.readFileSync('dist/data/demo.json'));const results=ordered(datasets.map(d=>analyze(d,task)));
        console.log(JSON.stringify({task,results,portfolio:portfolio(results.filter(r=>r.status==='pass').map(r=>r.id),datasets,results,task)}));"""
        out=subprocess.check_output(['node','--input-type=module','-e',script],cwd=ROOT)
        self.assertEqual(json.loads(out),evaluate(demo()))
    def test_experiment_is_reproducible(self):
        exp=experiments()
        self.assertEqual(exp,json.loads((ROOT/'dist/data/experiment.json').read_text()))
        self.assertGreater(exp['nearDuplicate']['matrix']['FP'],0)
    def test_model_rejects_unrecognized_keys(self):
        reply={'choices':[{'message':{'content':json.dumps({'intent':'compare','keys':['A','unknown','A']})}}]}
        with patch.dict(os.environ,DATALENS_MODEL_URL='http://localhost/fixture',DATALENS_MODEL='fixture'),patch('datalens.assistant.urlopen',return_value=io.BytesIO(json.dumps(reply).encode())):
            self.assertEqual(classify('A?',[{'key':'A','name':'A'}]),{'intent':'compare','keys':['A']})

class ApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,DATALENS_DB=str(Path(self.tmp.name)/'test.db'))
        self.env.start()
        self.client=TestClient(app)
        self.dataset=demo()
    def tearDown(self):
        self.client.close();self.env.stop();self.tmp.cleanup()
    def workspace(self):
        data=self.dataset; by_id={d['id']:d for d in data['datasets']}
        return {'revision':1,'runs':[{'n':1,'at':'2026-01-01T00:00:00Z','reason':'test','task':data['task'],'ids':list(by_id)}],'versions':by_id}
    def test_normal_entry_points(self):
        self.assertIn('content="local"',self.client.get('/').text)
        self.assertEqual(self.client.get('/api/health').json()['status'],'ok')
        self.assertEqual(self.client.get('/assets/app.js').status_code,200)
        self.assertEqual(self.client.get('/downloads/datalens-ai.zip').content[:2],b'PK')
        result=self.client.post('/api/evaluate',json=self.dataset).json()
        self.assertEqual(result,evaluate(self.dataset))
    def test_revision_conflict_and_immutability(self):
        state=self.workspace();put=lambda st,n:self.client.put('/api/workspace',json={'workspace':st,'expected':n})
        self.assertEqual(put(state,0).status_code,200)
        self.assertEqual(put(state,0).status_code,409)
        state['revision']=2
        state['runs'].append({**state['runs'][0],'n':2})
        original=deepcopy(state)
        state['runs'][0]['reason']='edited'
        self.assertEqual(put(state,1).status_code,409)
        self.assertEqual(put(original,1).status_code,200)
        self.assertEqual(self.client.get('/api/workspace').json()['workspace']['revision'],2)
    def test_quote_snapshot_and_legacy_run(self):
        state=self.workspace()
        first=state['runs'][0]
        put=lambda n:self.client.put('/api/workspace',json={'workspace':state,'expected':n})
        self.assertEqual(put(0).status_code,200)
        item=self.dataset['datasets'][0]
        batch=dict(id=item['id'],key=item['key'],version=item['version'],net_new=3,overlap=0,
                   amount=18,quote=dict(mode='package',price=18))
        snapshot=dict(batches=[batch],currency='USD',net_new=3,owned=0,total_cost=18,cost_per_net_new=6,
                      remaining_gaps=dict(first['task']['goals']))
        state['revision']=2
        state['runs'].append(dict(first,n=2,selection=[first['ids'][1]],purchase=snapshot))
        self.assertEqual(put(1).status_code,422)
        state['runs'][1]['selection']=[item['id']]
        self.assertEqual(put(1).status_code,200)
        runs=self.client.get('/api/workspace').json()['workspace']['runs']
        self.assertNotIn('purchase',runs[0])
        self.assertEqual(runs[1]['purchase'],snapshot)

    def test_invalid_input(self):
        self.dataset['task']['goals']['refund']=0
        self.assertEqual(self.client.post('/api/evaluate',json=self.dataset).status_code,422)

if __name__=='__main__':unittest.main()
