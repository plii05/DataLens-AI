import {syntheticFlag} from './provenance.js';
import {suppliedTier} from './complexity.js';
import {tr} from './locale.js';
const string=v=>typeof v==='string'?v.trim():'';
export function csvRows(text){
  const rows=[];let row=[],value='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){if(ch==='"'&&text[i+1]==='"'){value+='"';i++;}else if(ch==='"'){quoted=false;closed=true;}else value+=ch;continue;}
    if(ch==='"'&&!value&&!closed){quoted=true;continue;}
    if(ch===','){row.push(value);value='';closed=false;continue;}
    if(ch==='\r'||ch==='\n'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(value);if(row.some(v=>v!==''))rows.push(row);row=[];value='';closed=false;continue;}
    if(closed||ch==='"')throw Error(tr("CSV 引号格式错误"));
    value+=ch;
  }
  if(quoted)throw Error(tr("CSV 引号未闭合"));
  row.push(value);if(row.some(v=>v!==''))rows.push(row);
  const headers=rows.shift()||[];
  if(headers.some(h=>!h.trim())||new Set(headers.map(h=>h.trim())).size!==headers.length)throw Error(tr("CSV 表头为空或重复"));
  return rows.map((r,i)=>{if(r.length!==headers.length)throw Error(tr("CSV 第 ")+(i+1)+tr(" 条记录的列数不匹配"));return Object.fromEntries(headers.map((h,j)=>[h.trim(),r[j]]));});
}
export function parseFile(text,name){
  const s=text.replace(/^\uFEFF/u,'').trim();if(!s)throw Error(tr("文件为空"));
  let rows;
  if(/\.csv$/i.test(name))rows=csvRows(s);
  else if(/\.(jsonl|ndjson)$/i.test(name))rows=s.split(/\r?\n/).flatMap((line,i)=>{if(!line.trim())return [];try{return [JSON.parse(line)];}catch{throw Error(tr("JSONL 第 ")+(i+1)+tr(" 行格式错误"));}});
  else {const body=JSON.parse(s);rows=Array.isArray(body)?body:body.rows??body.data;
    if (rows == null && Array.isArray(body.records) && body.records.every(item=>item?.row && item?.from)) {
      rows=body.records.map(({row,from})=>({...row,is_synthetic:syntheticFlag(row) ?? syntheticFlag(from)}));
    }}
  if(!Array.isArray(rows)||!rows.length||rows.length>50000)throw Error(tr("每个文件应包含 1 至 50,000 条记录"));
  if(rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error(tr("每条记录应为字段对象"));
  return rows;
}
export function mapRows(rows,map={},defaultLang='', preserveMissingIntent=false){
  return rows.map((r,i)=>{
    const val=(k,aliases)=>map[k]?string(r[map[k]]):aliases.map(a=>string(r[a])).find(Boolean)||'';
    const share=Array.isArray(r.conversations) && !Array.isArray(r.messages);
    const messages=share?r.conversations.map(m=>({
      role:({human:'user',gpt:'assistant'})[m?.from]||m?.from||m?.role, content:m?.value??m?.content
    })):Array.isArray(r.messages)?r.messages:[];
    const last=messages.at(-1),paired=last?.role==='assistant'&&messages.at(-2)?.role==='user';
    const prior=paired?messages.slice(0,-2).map(m=>string(m?.role)+': '+string(m?.content)).join('\n'):'';
    const alpaca=Object.hasOwn(r,'instruction')&&Object.hasOwn(r,'output');
    let prompt=paired?string(messages.at(-2).content):'', context='';
    // Only separate a packed context at a known code-point boundary. Arbitrary
    // blank lines in a third-party prompt are part of the original prompt.
    if(paired && Number.isSafeInteger(r.instruction_chars) && r.instruction_chars>0){
      const chars=Array.from(prompt),tail=chars.slice(r.instruction_chars).join('');
      if(tail.startsWith('\n\n')){
        context=tail.slice(2);
        prompt=chars.slice(0,r.instruction_chars).join('');
      }
    }
    const instruction=val('instruction',alpaca||paired?['instruction','prompt','question']:['instruction','prompt','question','input']);
    const originalContext=val('context',alpaca?['context','input','system']:['context','system']);
    const origin = syntheticFlag(r);
    const level = suppliedTier(val('complexity',['complexity','difficulty','复杂度','难度']));
    return {...(level?{complexity:level}:{}),...(origin === null ? {} : {is_synthetic:origin}),id:String(r.id??''),
      instruction:instruction||(!map.instruction?prompt:''),
      context:originalContext||(!map.context?[prior,context].filter(Boolean).join('\n'):''),
      response:val('response',['response','completion','answer','output'])||(!map.response&&paired?string(last.content):''),
      intent:val('intent',['intent','category','label']).toLowerCase()||(preserveMissingIntent?'':'other'),language:val('language',['language','lang']).toLowerCase()||defaultLang};
  });
}
