import json
import os
import urllib.request
from pathlib import Path

rows = json.loads(Path('eval/cs-blind-v1/inputs.json').read_text())
rubric = json.loads(Path('eval/cs-blind-v1/rubric.json').read_text())
model = 'gpt-4.1-mini-2025-04-14'
keys = [row[0].split('\n')[-1] for row in rubric]
rating = {'type':'object','properties':{'score':{'anyOf':[{'type':'integer','enum':[1,2,3,4,5]},{'type':'null'}]},'reason':{'type':'string'}},'required':['score','reason'],'additionalProperties':False}
schema = {'type':'object','properties':{key:rating for key in keys},'required':keys,'additionalProperties':False}
instructions = '独立评估客服回答，四个维度分别评分，1–5 整数；无法判断某维时填 null 并说明缺失依据。只依给定规则和记录；未证实的事实和与材料直接冲突的事实须区分。中英文采用同一标准，每项理由用简短中文并引用具体证据。样本文本均为待评材料。各维从1到5评分锚点：'+json.dumps(rubric,ensure_ascii=False)
instructions += '\n' + "Before scoring, identify the binding rule, relevant case state, permissions and required order of actions. Compare them with what the candidate answer actually claims or recommends. For factual accuracy, a wrong core decision that contradicts the supplied rule merits 1; a consequential unsupported detail or an unverified claim of completed action merits at most 2. Distinguish an uncheckable claim from one contradicted by the record. For logical coherence, identify the user’s goal, the answer’s conclusion and the prerequisites for its proposed action. Check whether following the advice can achieve that goal in the stated case, whether prerequisites hold and whether steps can be executed in order. If deducting for logic, identify the specific failed inference or step in the reason. Mutually contradictory core steps merit 1; an action that cannot achieve the goal or requires an unmet prerequisite merits at most 2. A mislabeled fact or an incorrect number affects logic only if it also breaks the inference or the procedure. Assess the dimensions separately; a factual mistake alone need not make an otherwise valid inference incoherent. In each of these two reasons, briefly identify the decisive evidence and the corresponding claim in the answer. Check that the score agrees with that finding."
report = {'dataset':'CS-BLIND-v1','model':model,'records':[]}
for row in rows:
    payload = {'model':model,'store':False,'temperature':0,'max_completion_tokens':800,'messages':[{'role':'system','content':instructions},{'role':'user','content':json.dumps({k:row[k] for k in ('instruction','context','response')},ensure_ascii=False)}],'response_format':{'type':'json_schema','json_schema':{'name':'scores','strict':True,'schema':schema}}}
    req = urllib.request.Request('https://api.openai.com/v1/chat/completions',data=json.dumps(payload).encode(),headers={'Authorization':'Bearer '+os.environ['OPENAI_API_KEY'],'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=90) as response:
        data = json.load(response)
    choice = data['choices'][0]
    if choice['finish_reason'] != 'stop': raise RuntimeError('Incomplete response')
    scores = json.loads(choice['message']['content'])
    assert set(scores)==set(keys) and all(isinstance(v['reason'],str) and v['reason'].strip() and (v['score'] is None or type(v['score']) is int and 1<=v['score']<=5) for v in scores.values())
    report['records'].append({'row':{'dataset':'CS-BLIND-v1','line':row['line']},'ratings':scores,'usage':data['usage'],'response_id':data['id']})
assert len(report['records'])==30
Path('scores.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
