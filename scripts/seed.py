"""Build deterministic, entirely synthetic customer-support examples."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INTENTS = ['refund', 'shipping', 'account', 'billing']
QUESTIONS = {
    'refund': 'Could you check the refund status for order',
    'shipping': 'Where is the shipment associated with order',
    'account': 'How do I update the account attached to order',
    'billing': 'Can you explain the charge on invoice',
}
ANSWERS = {
    'refund': 'Open the returns page and check the refund timeline.',
    'shipping': 'Open the tracking page to view the latest carrier update.',
    'account': 'Use the account settings page to review the contact details.',
    'billing': 'Open the billing summary to review each item on the invoice.',
}
def row(prefix, i, intent):
    return {'id':f'{prefix}-{i+1:04}', 'instruction':f'{QUESTIONS[intent]} {prefix}{i+1:04}?',
            'response':ANSWERS[intent], 'intent':intent, 'language':'en'}
def version(key, name, rows, claimed=None, preview=False):
    return {'id':key+'-1','key':key,'version':1,'name':name,'source':'DataLens 合成样例',
            'scope':'preview' if preview else 'full','claimed':claimed if claimed is not None else len(rows),
            'license':'' if preview else '项目自建合成数据','review':'',
            'rows':rows,'parent':None,'note':'初始交付','synthetic':True}
def noise(rows, prefix, counts):
    valid=list(rows)
    bad, other, dup=counts
    for i in range(bad):
        rows.append({**row(prefix+'F',i,'billing'),'response':''})
    for i in range(other):
        rows.append({**row(prefix+'L',i,'shipping'),'language':'fr','instruction':f'Où est ma commande {prefix}{i} ?'})
    for i in range(dup):
        rows.append({**valid[30+i],'id':f'{prefix}-dup-{i+1}'})
def main():
    a=[row('A',i,intent) for i,intent in enumerate(['refund']*300+['shipping']*420+['account']*240+['billing']*240)]
    d=[{**r,'id':f'D-shared-{i+1}'} for i,r in enumerate(a[:300])]
    d.extend(row('D',i,'refund' if i<80 else 'shipping') for i in range(100))
    b=[row('B',i,INTENTS[i%4]) for i in range(1540)]
    for i in range(3):
        b[5+i]={**b[i],'id':b[5+i]['id'],'response':b[i]['response']+' Select the relevant order to continue.'}
    benchmarks=[b[i]['instruction'] for i in range(5)]
    c=[row('C',i,INTENTS[i%4]) for i in range(180)]
    noise(a,'A',(20,40,60))
    noise(b,'B',(2,4,6))
    task={'name':'英文客服指令微调','mode':'selection','language':'en','minRows':100,'maxOverlap':0,
          'full':True,'license':True,'benchmarks':benchmarks,
          'goals':{'refund':650,'shipping':450,'account':150,'billing':150},
          'weights':{'refund':3,'shipping':2,'account':1,'billing':1}}
    data={'task':task,'datasets':[version('A','Support Atlas',a),version('B','ServiceBench',b),
         version('C','HelpDesk Preview',c,5000,True),version('D','Refund Focus',d)]}
    out=ROOT/'dist/data/demo.json'
    out.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
if __name__=='__main__': main()
