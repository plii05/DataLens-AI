import test from 'node:test';
import assert from 'node:assert/strict';
import {mapRows,parseFile} from '../dist/assets/import.js';
import {mixLineage,originShares,warningStatus} from '../dist/assets/provenance.js';

const row = (text, origin={}) => ({instruction:text,response:'a',intent:'refund',...origin});
test('merged provenance survives deduplication, masks and JSON round trips',()=>{
  const h=row('prior',{is_synthetic:false});
  const ds=[{id:'a',version:2,synthetic:true,rows:[h,row('new',{is_synthetic:true}),row('legacy')]}];
  const rs=[{id:'a',status:'pass',valid:[0,1,2],issues:[]}];
  const merged=mixLineage(ds,rs,['a'],{procurement:{history:{id:'h',rows:[h]}}},true);
  assert.equal(merged.exclusions.length,1);
  assert.deepEqual(merged.records.map(x=>x.from.is_synthetic),[false,true,null]);
  assert.deepEqual(merged.records.map(x=>x.row.is_synthetic),[false,true,null]);
  const imported=mapRows(parseFile(JSON.stringify(merged),'mix.json'));
  assert.deepEqual(imported.map(r=>r.is_synthetic),[false,true,undefined]);
  const bins=originShares(merged.records,[row('new'),row('draft')]);
  assert.deepEqual(bins,[{scene:'refund',total:4,synthetic:2,unknown:1,added:1}]);
});
test('strictly above limit triggers warning and missing source yields uncertainty',()=>{
  assert.equal(warningStatus({total:10,synthetic:2,unknown:0},20),'within');
  assert.equal(warningStatus({total:10,synthetic:2,unknown:1},20),'uncertain');
  assert.equal(warningStatus({total:10,synthetic:2,unknown:1},15),'above');
  assert.deepEqual(mapRows([row('A',{synthetic:true}),row('B',{is_synthetic:'false'})]).map(x=>x.is_synthetic),[true,false]);
});
