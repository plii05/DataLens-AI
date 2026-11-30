"""Small, labelled offline experiments. Each evaluation query is held out from catalog text."""
from collections import Counter
import re
from difflib import SequenceMatcher

CATALOG = {
    'returns': ('refund return policy returns repayment', 0.87, True),
    'parcel': ('shipping shipment delivery tracking courier parcel', 0.88, True),
    'profile': ('account password reset login customer profile', 0.81, True),
    'charges': ('billing invoice charge payment bank statement', 0.90, True),
    'unverified': ('refund shipping account billing customer support', 0.32, False),
}
# Frozen vocabulary describes support intents. Test queries are not indexed.
VOCAB = {'money':'refund','reimbursement':'refund','package':'shipping','arrive':'shipping',
         'signin':'login','credentials':'password','receipt':'invoice','fee':'charge'}
QUERIES = [
    ('money back after cancellation','returns'),('customer support refund','returns'),
    ('when will my package arrive','parcel'),('customer support shipping','parcel'),
    ('forgotten signin credentials','profile'),('cannot reset my password','profile'),
    ('receipt shows an unexpected fee','charges'),('explain billing on my statement','charges'),
    ('reverse an unwanted purchase','returns'),('unable to authenticate','profile')]
PAIRS = [
    ('where is my order','where is my order?',True),
    ('please cancel my order','please cancel this order',True),
    ('refund for my parcel','refund for the parcel',True),
    ('reset my account password','change my sign in credentials',True),
    ('please cancel my order','please do not cancel my order',False),
    ('where is my order','why is my card declined',False),
    ('update billing address','update shipping address',False),
    ('invoice for order 123','invoice for order 456',False)]
def words(s): return set(re.findall(r'[a-z0-9]+',s.lower()))
def similarity(q, text):
    return len(q & text)/max(1,len(q|text))
def experiments():
    methods={'lexical':[],'hybrid':[],'quality_rerank':[]}
    for query,target in QUERIES:
        raw=words(query)
        expanded=raw | {VOCAB[w] for w in raw if w in VOCAB}
        for mode,results in methods.items():
            def score(name):
                doc, quality, eligible=CATALOG[name]
                lexical=similarity(raw,words(doc))
                hybrid=.45*lexical+.55*similarity(expanded,words(doc))
                if mode=='lexical': return lexical
                if mode=='hybrid': return hybrid
                return (hybrid*(.75+.25*quality)) if eligible else -1
            ranking=sorted(CATALOG,key=lambda name:(-score(name),name))
            # On a zero-match query, abstain instead of crediting alphabetical chance.
            rank=ranking.index(target)+1 if score(target)>0 else None
            results.append(dict(query=query,target=target,top=ranking[0] if score(ranking[0])>0 else None,rank=rank))
    methods={k:{'top1':sum(q['rank']==1 for q in v)/len(v),'mrr':round(sum(1/q['rank'] if q['rank'] else 0 for q in v)/len(v),3),'queries':v} for k,v in methods.items()}
    pairs=[];cm=Counter()
    for a,b,truth in PAIRS:
        score=SequenceMatcher(None,a,b,autojunk=False).ratio(); pred=score>=.78
        cm[('T' if pred==truth else 'F')+('P' if pred else 'N')]+=1
        pairs.append(dict(left=a,right=b,truth=truth,predicted=pred,similarity=round(score,3)))
    return {'scope':'合成小样本；结果仅描述此评测集','queryCount':len(QUERIES),'ranking':methods,'nearDuplicate':{
        'threshold':.78,'matrix':dict(cm),'precision':round(cm['TP']/max(1,cm['TP']+cm['FP']),3),
        'recall':round(cm['TP']/max(1,cm['TP']+cm['FN']),3),'pairs':pairs}}
