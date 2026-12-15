import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from datalens.engine import ROOT
from datalens.verify import VerificationError, verify

# Workbench builds the real archive, Python consumes it independently.
EXPORT = """
import fs from 'node:fs';
import {demoWorkspace} from './dist/assets/demo-tour.js';
import {analyze} from './dist/assets/engine.js';
import {mixLineage} from './dist/assets/provenance.js';
import {purchaseReceipt} from './dist/assets/purchase-audit.js';
import {trainingPool,trainingSplit,trainingFiles,withChecksums} from './dist/assets/training-export.js';
import {zipTextFiles} from './dist/assets/training-zip.js';
const fixture=JSON.parse(fs.readFileSync('./dist/data/procurement-demo.json'));
const {versions,runs}=demoWorkspace(fixture,'sandbox'),{task,ids}=runs[0];
const ds=ids.map(id=>versions[id]);
task.procurement.settlements[ds[1].parent].mode='increment';
ds[0].rows.at(-1).instruction='🛍️ Shipment status';
ds[0].rows.at(-1).context='Order context';
const rs=ds.map(d=>analyze(d,task)),purchase=purchaseReceipt(ds,rs,ids,task,versions);
const pool=trainingPool(mixLineage(ds,rs,ids,task).records,task);
const options={format:process.argv[1],seed:7,validationPercent:Number(process.argv[2])};
const files=trainingFiles(trainingSplit(pool,options),options,{run:1,selection:ids,purchase},task);
process.stdout.write(Buffer.from(await zipTextFiles(await withChecksums(files)).arrayBuffer()));
"""


def export(fmt='ChatML', percent=10):
    return subprocess.check_output(['node', '--input-type=module', '-e', EXPORT, fmt, str(percent)], cwd=ROOT)


class VerifyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = export()

    def setUp(self):
        with ZipFile(io.BytesIO(self.data)) as z:
            self.files = {k:z.read(k) for k in z.namelist()}

    def pack(self, refresh=True):
        if refresh:
            self.files['checksums.sha256'] = ''.join(
                f'{hashlib.sha256(v).hexdigest()}  {k}\n'
                for k, v in self.files.items() if k != 'checksums.sha256').encode()
        output = io.BytesIO()
        with ZipFile(output, 'w') as archive:
            for name, data in self.files.items():
                archive.writestr(name, data)
        output.seek(0)
        return output

    def test_browser_formats_and_cli(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'training.zip'
            for fmt in ('ChatML','ShareGPT','Alpaca'):
                path.write_bytes(export(fmt))
                summary = json.loads(subprocess.check_output([sys.executable,'-m','datalens','verify',path],cwd=ROOT))
                self.assertEqual((summary['format'],summary['train'],summary['validation']),(fmt,28,3))
                self.assertEqual((summary['owned'],summary['net_new']),(14,17))
            self.assertEqual(verify(io.BytesIO(export(percent=0)))['validation'],0)

    def test_changed_file_and_missing_checksum(self):
        self.files['val.jsonl'] += b' '
        with self.assertRaisesRegex(VerificationError, 'SHA-256'):
            verify(self.pack(False))
        self.files.pop('checksums.sha256')
        with self.assertRaisesRegex(VerificationError, 'checksums'):
            verify(self.pack(False))

    def test_rehashed_wrong_lineage(self):
        rows=self.files['lineage.jsonl'].splitlines()
        rows[0]=json.dumps(dict(json.loads(rows[0]),line=999)).encode()
        self.files['lineage.jsonl']=b'\n'.join(rows)
        with self.assertRaisesRegex(VerificationError, '血缘行号'):
            verify(self.pack())

    def test_quarantined_source_cannot_reappear_in_either_split(self):
        first = json.loads(self.files['lineage.jsonl'].splitlines()[0])['source']
        review = [dict(dataset=first['dataset'], version=first['version'], line=first['line'],
                       kind='ngram', benchmark=1)]
        old = json.loads(self.files['manifest.json'])
        old['review'] = review
        self.files['manifest.json'] = json.dumps(old).encode()
        with self.assertRaisesRegex(VerificationError, '隔离清单'):
            verify(self.pack())
        current = json.loads(self.files['dataset_manifest.json'])
        current['export_filters']['benchmark_review'] = review
        current['export_filters']['excluded_rows']['ngram'] = 1
        self.files['dataset_manifest.json'] = json.dumps(current).encode()
        with self.assertRaisesRegex(VerificationError, '已隔离评测记录'):
            verify(self.pack())

    def test_rehashed_split_leakage(self):
        for name in ['train.jsonl','val.jsonl']:
            rows=self.files[name].splitlines()
            first=json.loads(rows[0])
            first['messages'][0]['content']='Order' if name=='train.jsonl' else 'ＯＲＤＥＲ'
            rows[0]=json.dumps(first).encode()
            self.files[name]=b'\n'.join(rows)
        meta=[json.loads(line) for line in self.files['lineage.jsonl'].splitlines()]
        for row in meta:
            if row['line']==1:
                row['instruction_chars']=5
        self.files['lineage.jsonl']='\n'.join(map(json.dumps, meta)).encode()
        with self.assertRaisesRegex(VerificationError, '跨训练集'):
            verify(self.pack())

    def test_rehashed_quote_mismatch(self):
        for filename in ['manifest.json','dataset_manifest.json']:
            meta=json.loads(self.files[filename])
            meta['purchase']['batches'][1]['quote']['tiers'][0]['rate']=99
            self.files[filename]=json.dumps(meta).encode()
        with self.assertRaisesRegex(VerificationError,'报价'):
            verify(self.pack())
