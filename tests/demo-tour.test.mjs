import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demoWorkspace} from '../dist/assets/demo-tour.js';
import {analyze} from '../dist/assets/engine.js';
const fixture=JSON.parse(readFileSync(new URL('../dist/data/procurement-demo.json',import.meta.url)));
test('tour inputs isolate the actual offer, source row and accepted training variants',()=>{
  const original=JSON.stringify(fixture);
  for(const kind of ['pricing','evidence','sandbox']){
    const workspace=demoWorkspace(fixture,kind),run=workspace.runs[0];
    const ds=run.ids.map(id=>workspace.versions[id]),b=ds.find(d=>d.key==='B');
    if(kind==='pricing')assert.equal(run.task.procurement.settlements[b.id].mode,'increment');
    if(kind==='evidence')assert.deepEqual(b.rows[0],fixture.datasets[1].rows[0]);
    if(kind==='sandbox'){
      assert.equal(b.version,2);assert.ok(workspace.versions[b.parent]);
      assert.ok(ds.every(d=>analyze(d,run.task).status==='pass'));
    }
  }
  assert.equal(JSON.stringify(fixture),original);
});
