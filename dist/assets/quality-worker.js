import {scanRows,cleanRows} from './deep-scan.js';
import {filterColumns,matchesFilter,openFilterDatabase} from './quality-filter.js';

let rows, scan, index, connection;
self.onmessage = async ({data}) => {
  try {
    if (data.type === 'scan') {
      rows = data.rows;
      scan = scanRows(rows, data.benchmarks, {maxTokens:data.limit});
      self.postMessage({type:'scan', scan});
    } else if (data.type === 'filter') {
      index ??= scan.rows.map((entry,i)=>filterColumns(rows[i],entry));
      connection ??= openFilterDatabase(index).catch(()=>null);
      const filter = await connection;
      if (filter) {
        try {
          self.postMessage({type:'filtered', engine:'DuckDB-Wasm', serial:data.serial, lines:filter(data.spec)});
          return;
        } catch { connection=Promise.resolve(null); }
      }
      const lines=index.filter(record=>matchesFilter(record,data.spec)).map(r=>r.line);
      self.postMessage({type:'filtered',engine:'JavaScript',serial:data.serial,lines});
    } else if (data.type === 'clean') {
      self.postMessage({type:'clean',settingsKey:data.settingsKey,result:cleanRows(rows, scan, data.options)});
    }
  } catch (error) {
    self.postMessage({type:'error', message:String(error.message || error)});
  }
};
