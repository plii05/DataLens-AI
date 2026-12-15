import {analyze,cleanRows,portfolio} from './engine.js';
import {maskText,sensitiveFields} from './pii.js';
import {settlementAmount,settlementQuote} from './procurement.js';
import {language} from './locale.js';
import {esc,pane,table,td} from './ui.js';

const t=(zh,en)=>language()==='en'?en:zh;
const money=n=>n==null?'—':n.toLocaleString(language(),{maximumFractionDigits:6});

// Preview only. Recheck after masking because two rows can collapse to one content key.
export function forecastDelivery(dataset,result,task) {
  if(result.status!=='block') return {dataset,result};
  const rows=cleanRows(dataset,task).map(row=>{
    const copy={...row};
    for(const field of sensitiveFields) if(typeof row[field]==='string') copy[field]=maskText(row[field]);
    return copy;
  });
  const preview={...dataset,rows};
  return {dataset:preview,result:analyze(preview,task)};
}

// Use the applied purchase order, including manual selections. A missing price stays unknown.
export function purchaseReceipt(datasets,results,selection,task,versions={}) {
  const summary=portfolio(selection,datasets,results,task);
  const batches=summary.steps.map(step=>{
    const d=datasets.find(x=>x.id===step.id);
    const quote=d.scope==='full'?settlementQuote(d,task,versions):null;
    return {id:d.id,key:d.key,version:d.version,net_new:step.added,overlap:step.overlap,
      quote,amount:settlementAmount(quote,step.added)};
  });
  const added=batches.reduce((n,b)=>n+b.net_new,0);
  const total=batches.some(b=>b.amount==null)?null:Number(batches.reduce((sum,b)=>sum+b.amount,0).toFixed(10));
  return {currency:task.procurement?.currency||null,batches,net_new:added,owned:summary.total-added,
    total_cost:total,cost_per_net_new:added && total!=null?total/added:null,remaining_gaps:summary.gaps};
}

export function appliedReceipt(ds,rs,mix,run,versions) {
  const saved=run.purchase;
  if(saved && saved.batches.length===mix.length && saved.batches.every((b,i)=>b.id===mix[i]))
    return saved;
  return purchaseReceipt(ds,rs,mix,run.task,versions);
}

export function receiptLines(receipt) {
  const currency=receipt.currency?' '+receipt.currency:'';
  const cost=n=>n==null?t('报价待核实','Price pending'):money(n)+currency;
  const steps=receipt.batches.map(b=>b.key+' v'+b.version+' · '+t('净增 ','Net new ')+b.net_new+' · '+cost(b.amount));
  return [t('当前组合','Applied mix')+' · '+(steps.length?steps.join(' / '):t('未选择批次','No batches selected')),
    t('预计支出','Estimated spend')+' · '+cost(receipt.total_cost)+' · '+t('净新增 ','Net new ')+receipt.net_new+
      ' · '+t('每条净新增成本 ','Cost per net-new row ')+(receipt.cost_per_net_new==null?'—':cost(receipt.cost_per_net_new))];
}

export function pricedForecast(training,receipt){
  return {...training,cost_per_net_new:training.net_new && receipt.total_cost!=null
    ? receipt.total_cost/training.net_new:null};
}

export function forecastLine(training,receipt){
  const {net_new,cost_per_net_new:unit}=pricedForecast(training,receipt);
  return t('默认过滤后、采样前预计可训练新增 ','Estimated trainable gain after default filtering, before sampling ')+net_new+
    ' · '+t('每条可训练新增成本 ','Cost per trainable gain ')+(unit==null?'—':money(unit)+' '+(receipt.currency||''));
}

export function receiptPane(receipt,run,training) {
  if(!receipt.batches.length)return '';
  const rows=receipt.batches.map(b=>td(esc(b.key)+' · v'+Number(b.version),
    b.quote==null?'—':b.quote.mode==='package'?t('整包','Package'):t('阶梯','Tiered'),
    String(b.overlap),String(b.net_new),money(b.amount)));
  return pane(t('当前组合结算','Applied mix costs'),'compare',
    '<p class="sub">'+t('按加入顺序扣除库存与前序批次的重复记录。采样和验证集切分不会改变报价。','Inventory and earlier batches take precedence. Sampling and validation do not change the payment.')+'</p>'+
    table([t('批次','Batch'),t('结算方式','Terms'),t('重合','Overlap'),t('净新增','Net new'),t('预计支出','Spend')],rows)+
    '<p class="receipt-total">'+esc(receiptLines(receipt)[1])+'</p>'+
    (training?'<p data-training-forecast>'+esc(forecastLine(training,receipt))+'</p>':'')+
    '<p class="note">'+(receipt===run.purchase?t('沿用保存组合时的报价。再次保存组合可按当前报价重新结算。','Using the saved quote snapshot. Save the mix again to use current prices.'):
      t('使用当前报价。保存组合可保留报价和结算明细。','Uses current quotes. Save this mix to preserve its prices and payment details.'))+'</p>');
}
