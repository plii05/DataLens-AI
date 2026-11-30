import json
import subprocess
import unittest
from datalens.engine import ROOT, analyze
from datalens.pii import mask_text, pii_categories


class PrivacyGateTests(unittest.TestCase):
    def test_shared_javascript_and_python_results(self):
        path = ROOT / "dist/data/quality-demo.json"
        fixture = json.loads(path.read_text())
        task = {**fixture["task"], "maxPiiRows": 0}
        dataset = fixture["datasets"][0]
        result = analyze(dataset, task)
        self.assertEqual(result["excluded"]["pii"], 2)
        javascript = """
import fs from 'node:fs';
import {analyze} from './dist/assets/engine.js';
const {dataset,task} = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(analyze(dataset,task)));
"""
        output = subprocess.check_output(["node","--input-type=module","-e",javascript], cwd=ROOT,
                                          input=json.dumps(dict(task=task, dataset=dataset)), text=True)
        self.assertEqual(result, json.loads(output))
        self.assertNotIn("pii", analyze(dataset, fixture["task"])["excluded"])

    def test_raw_rows_and_masking(self):
        sample = {"id":"qa@example.invalid","instruction":"","response":"13800138000",
                  "context":"api_key=DEMO_ONLY_0000000012345"}
        self.assertEqual(pii_categories(sample), ["EMAIL","KEY","PHONE"])
        self.assertEqual(mask_text(sample["context"]), "[KEY]")
        self.assertEqual(pii_categories({"response":"Contact [EMAIL] or [PHONE]"}), [])
