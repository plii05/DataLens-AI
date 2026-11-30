"""Single-user local API. Run on loopback. The browser and CLI share the same file format."""
import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator
from .engine import ROOT, evaluate
from .assistant import configured, classify

class Task(BaseModel):
    name: str=Field(min_length=1,max_length=100)
    procurement: dict | None = None
    mode: Literal['selection','acceptance']
    language: Literal['en','zh','any']
    minRows: int=Field(ge=1,le=1000000)
    maxPiiRows: int | None=Field(default=None,ge=0,le=1000000)
    complexityMin: dict[str,dict[Literal['basic','reasoning','correction'],Annotated[int,Field(strict=True,ge=0,le=1000000)]]] | None = None
    maxOverlap: int=Field(ge=0,le=100000)
    full: bool
    license: bool
    benchmarks: list[str]
    goals: dict[str,int]
    weights: dict[str,int]
    @model_validator(mode='after')
    def check_goals(self):
        if not self.goals or '__review__' in self.goals or set(self.goals)!=set(self.weights) or min(self.goals.values())<1 or min(self.weights.values())<0 or sum(self.weights.values())==0:
            raise ValueError('目标与权重不合法')
        if self.complexityMin and not set(self.complexityMin).issubset(self.goals):
            raise ValueError('样本难度要求必须对应已配置的场景')
        return self

class Row(BaseModel):
    complexity: str | None = Field(default=None,max_length=64)
    is_synthetic: bool | None = None
    classification: dict | None = None
    id: str=''
    instruction: str=''
    context: str=''
    response: str=''
    language: str=''
    intent: str='other'
class Dataset(BaseModel):
    supplier: str | None=Field(default=None,max_length=300)
    lineage: dict | None = None
    id: str=Field(min_length=1)
    key: str=Field(min_length=1)
    name: str=Field(min_length=1)
    version: int=Field(ge=1)
    parent: str|None=None
    scope: Literal['full','preview']
    source: str
    claimed: int=Field(ge=0)
    license: str=''
    review: str=''
    note: str=''
    synthetic: bool=False
    rows: list[Row]=Field(max_length=50000)
class Payload(BaseModel):
    task: Task
    datasets: list[Dataset]=Field(min_length=1)
    @model_validator(mode='after')
    def check_ids(self):
        if len({d.id for d in self.datasets})!=len(self.datasets): raise ValueError('重复的版本 ID')
        return self
class Run(BaseModel):
    n: int=Field(ge=1)
    at: str
    reason: str
    task: Task
    ids: list[str]
    selection: list[str]|None=None
class Workspace(BaseModel):
    revision: int=Field(ge=1)
    versions: dict[str,Dataset]
    runs: list[Run]=Field(min_length=1)
    @model_validator(mode='after')
    def validate_references(self):
        if [r.n for r in self.runs]!=list(range(1,self.revision+1)): raise ValueError('运行编号不连续')
        for k,d in self.versions.items():
            if k!=d.id or (d.parent and d.parent not in self.versions): raise ValueError('候选版本引用无效')
        for r in self.runs:
            if r.selection and any(v not in r.ids for v in r.selection): raise ValueError('组合引用无效')
            if any(v not in self.versions for v in r.ids) or len({self.versions[v].key for v in r.ids})!=len(r.ids): raise ValueError('运行中的候选引用无效')
        return self
class Write(BaseModel):
    expected: int=Field(ge=0)
    workspace: Workspace

app=FastAPI(title='DataLens AI',version='1.0.0')
def db():
    path=Path(os.environ.get('DATALENS_DB',str(Path.home()/'.datalens-ai'/'workspace.sqlite3')))
    path.parent.mkdir(parents=True,exist_ok=True)
    conn=sqlite3.connect(path,timeout=10)
    conn.execute('CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, revision INTEGER, body TEXT)')
    return conn
@app.get('/api/health')
def health(): return {'status':'ok','storage':'sqlite'}
@app.post('/api/evaluate')
def api_evaluate(data:Payload): return evaluate(data.model_dump(exclude_none=True))
@app.get('/api/workspace')
def read_workspace():
    with closing(db()) as c:
        row=c.execute('SELECT body FROM workspace WHERE id=1').fetchone()
        return {'workspace':json.loads(row[0]) if row else None}
@app.put('/api/workspace')
def put_workspace(data:Write,request:Request):
    origin=request.headers.get('origin')
    if origin and origin.rstrip('/')!=str(request.base_url).rstrip('/'): raise HTTPException(403,'Cross-origin mutation denied')
    if data.workspace.revision!=data.expected+1: raise HTTPException(409,'Revision mismatch')
    body=data.workspace.model_dump()
    for run in body['runs']:
        for field in ('maxPiiRows','procurement','complexityMin'):
            if run['task'].get(field) is None: run['task'].pop(field, None)
    for dataset in body['versions'].values():
        for row in dataset['rows']:
            for field in ('is_synthetic','classification','complexity'):
                if row.get(field) is None: row.pop(field, None)
        for field in ('lineage','supplier'):
            if dataset.get(field) is None: dataset.pop(field, None)
    encoded=json.dumps(body,ensure_ascii=False,separators=(',',':'))
    with closing(db()) as c, c:
        c.execute('BEGIN IMMEDIATE')
        current=c.execute('SELECT revision,body FROM workspace WHERE id=1').fetchone()
        if (current[0] if current else 0)!=data.expected: raise HTTPException(409,'Workspace has changed')
        if current:
            previous=json.loads(current[1])
            if body['runs'][:-1]!=previous['runs'] or any(body['versions'].get(k)!=v for k,v in previous['versions'].items()):
                raise HTTPException(409,'Historical runs and versions are immutable')
        c.execute('INSERT OR REPLACE INTO workspace VALUES (1,?,?)',(body['revision'],encoded))
    return {'revision':body['revision']}
@app.get('/',response_class=HTMLResponse)
def index():
    return (ROOT/'dist/index.html').read_text(encoding='utf-8').replace('content="browser"','content="local"')
class CandidateName(BaseModel):
    key: str=Field(max_length=50)
    name: str=Field(max_length=100)
class Question(BaseModel):
    question: str=Field(min_length=1,max_length=300)
    candidates: list[CandidateName]=Field(max_length=500)
@app.get('/api/assistant')
def assistant_status(): return {'configured':configured()}
@app.post('/api/assistant')
def assistant_intent(data:Question,request:Request):
    origin=request.headers.get('origin')
    if origin and origin.rstrip('/')!=str(request.base_url).rstrip('/'): raise HTTPException(403,'Cross-origin request denied')
    if not configured(): raise HTTPException(503,'未配置模型')
    try: return classify(data.question,[c.model_dump() for c in data.candidates])
    except ValueError as exc: raise HTTPException(502,str(exc)) from exc
@app.get('/downloads/datalens-ai.zip')
def download_source():
    from fastapi.responses import Response
    from .package import archive_bytes
    return Response(archive_bytes(),media_type='application/zip',headers={'Content-Disposition':'attachment; filename="datalens-ai.zip"'})
from .model_api import router as model_router
from .classify_api import router as classify_router
app.include_router(classify_router)
app.include_router(model_router)
app.mount('/',StaticFiles(directory=ROOT/'dist'),name='web')
