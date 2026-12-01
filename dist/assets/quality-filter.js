const flagNames = ['missing','exact','fuzzy','benchmark','ngram','pii','toxicity','bias','garbled','long'];
const bit = name => {
  const index = flagNames.indexOf(name);
  return index === -1 ? 0 : 1 << index;
};

export function filterColumns(row, entry) {
  return {line:entry.line, intent:String(row.intent || '').toLowerCase(),
    chars:Array.from(row.response || '').length, flags:entry.kinds.reduce((n,name)=>n|bit(name),0)};
}

export function matchesFilter(record, spec) {
  if (spec.unknown || (spec.kind && !(record.flags & bit(spec.kind)))) return false;
  if (spec.duplicate && !(record.flags & (bit('exact') | bit('fuzzy')))) return false;
  if (spec.pii && !(record.flags & bit('pii'))) return false;
  if (spec.limit != null && record.chars >= spec.limit) return false;
  return !spec.intents || spec.intents.includes(record.intent);
}

export function filterStatement(spec) {
  const clauses=[],params=[];
  function add(clause, ...values) { clauses.push(clause); params.push(...values); }
  if (spec.unknown) add('FALSE');
  if (spec.kind) add('(flags & CAST(? AS INTEGER)) <> 0',bit(spec.kind));
  if (spec.duplicate) add('(flags & CAST(? AS INTEGER)) <> 0',bit('exact')|bit('fuzzy'));
  if (spec.pii) add('(flags & CAST(? AS INTEGER)) <> 0',bit('pii'));
  if (spec.limit != null) add('chars < ?',spec.limit);
  if (spec.intents?.length) add('intent IN ('+spec.intents.map(()=>'?').join(',')+')',...spec.intents);
  return {sql:'SELECT line FROM evidence'+(clauses.length?' WHERE '+clauses.join(' AND '):'')+' ORDER BY line',params};
}

export async function openFilterDatabase(records) {
  const duck = await import('../vendor/duckdb/database.mjs');
  const url = new URL('../vendor/duckdb/database.wasm.gz',import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw Error('Wasm bundle unavailable');
  const packed = await response.blob();
  const header = new Uint8Array(await packed.slice(0,2).arrayBuffer());
  const wasm = header[0]===31 && header[1]===139 ?
    await new Response(packed.stream().pipeThrough(new DecompressionStream('gzip'))).blob() : packed;
  const mainModule = URL.createObjectURL(new Blob([wasm],{type:'application/wasm'}));
  let db;
  try {
    db = await duck.createDuckDB({mvp:{mainModule}},new duck.VoidLogger(),duck.BROWSER_RUNTIME);
    let timer;
    try {
      await Promise.race([db.instantiate(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Wasm initialization timed out')),30000);})]);
    } finally {clearTimeout(timer);}
  } finally { URL.revokeObjectURL(mainModule); }
  db.open({query:{castBigIntToDouble:true},allowUnsignedExtensions:false});
  const conn = db.connect();
  conn.query('CREATE TABLE evidence(line INTEGER, intent INTEGER, chars INTEGER, flags INTEGER)');
  const codes = new Map();
  // Only bounded integer metadata enters the temporary SQL relation. Raw text stays in the scan worker.
  for (let start=0;start<records.length;start+=512) {
    const tuples=records.slice(start,start+512).map(record=>{
      if (!codes.has(record.intent)) codes.set(record.intent,codes.size);
      const values=[record.line,codes.get(record.intent),record.chars,record.flags];
      if (!values.every(Number.isSafeInteger)) throw Error('Invalid filter index');
      return '('+values.join(',')+')';
    });
    conn.query('INSERT INTO evidence VALUES '+tuples.join(','));
  }
  return spec=>{
    const intents=spec.intents?.map(intent=>codes.get(intent) ?? -1);
    const {sql,params}=filterStatement({...spec,intents});
    const statement=conn.prepare(sql);
    try {return Array.from(statement.query(...params).getChild('line').toArray());}
    finally {statement.close();}
  };
}
