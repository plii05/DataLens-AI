import json
import tempfile
import unittest
from pathlib import Path
from datalens.api import Task
from datalens.engine import analyze
from datalens.stream import audit

class ComplexityFloors(unittest.TestCase):
    def test_template_runtime_and_stream_agree(self):
        task=Task(name='SFT',mode='acceptance',minRows=1,maxOverlap=0,full=False,license=False,
                  goals={'shipping':1},weights={'shipping':1},language='en',benchmarks=['benchmark'],
                  complexityMin={'shipping':{'correction':2}}).model_dump(exclude_none=True)
        rows=[{'instruction':'My delivery failed', 'response':'We can trace it.', 'intent':'shipping', 'language':'en'},
              {'instruction':'Tracking number?', 'response':'In your receipt.', 'intent':'shipping', 'language':'en'}]
        result=analyze({'id':'a','key':'A','scope':'full','rows':rows},task)
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'batch.jsonl'
            path.write_text(''.join(json.dumps(row)+'\n' for row in rows),encoding='utf-8')
            stream=audit(path,task)
        self.assertEqual(result['complexityCounts'],stream['complexityCounts'])
        self.assertEqual(result['status'],'pass')
        self.assertEqual(stream['status'],'block')
