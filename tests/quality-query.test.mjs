import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = {documentElement:{lang:'zh-CN'},addEventListener(){}};
const {parseQualityQuery} = await import('../dist/assets/quality-lab.js');

test('compound finance, short-response and duplicate query applies every recognized filter', () => {
  const row = {response:'退款', intent:'finance'};
  for (const query of ['金融场景下回复少于 50 字且重复', 'Finance duplicates with responses under 50 characters']) {
    const filters = parseQualityQuery(query);
    assert.equal(filters.tags.length,3);
    assert(filters.test(row,{kinds:['exact']}));
    assert(filters.test(row,{kinds:['fuzzy']}));
    assert(!filters.test({...row,intent:'other'},{kinds:['exact']}));
    assert(!filters.test({...row,response:'字'.repeat(50)},{kinds:['exact']}));
    assert(!filters.test(row,{kinds:['pii']}));
  }
});

test('unsupported natural language returns no matches and no applied constraints', () => {
  const filters = parseQualityQuery('please rank them by customer satisfaction');
  assert.deepEqual(filters.tags,[]);
  assert(!filters.test({}, {kinds:[]}));
});

test('cleanup diff preserves row alignment, distinguishes field changes, escapes HTML and masks contacts', async () => {
  const {cleanupDiff}=await import('../dist/assets/quality-lab.js');
  const rows=[{instruction:'removed'},{response:'<a> hi@example.org'},{response:'unchanged'}];
  const result={rows:[{response:'<a> [EMAIL]'},rows[2]],changes:[
    {line:1,action:'remove',reasons:['exact']},{line:2,action:'mask',reasons:['pii']}]};
  const html=cleanupDiff(rows,result);
  assert(!html.includes('hi@example.org'));
  assert(html.includes('&lt;a&gt; 〈已遮盖 EMAIL〉'));
  assert(html.includes('&lt;a&gt; [EMAIL]'));
  assert(!html.includes('unchanged'));
});
