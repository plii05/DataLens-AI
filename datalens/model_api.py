"""Run bounded model previews against locally persisted workspace revisions."""
import ipaddress
import os
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from . import models

router = APIRouter(prefix='/api/model-lab')


class PreviewRequest(BaseModel):
    run: int = Field(ge=1)
    ids: list[str] = Field(min_length=1)
    count: int = Field(ge=1, le=50)


@router.get('')
def model_status():
    try:
        endpoint = urlsplit(os.environ.get('DATALENS_MODEL_URL', ''))
        host = endpoint.hostname or ''
        local = host == 'localhost'
        if not local and host:
            try:
                local = ipaddress.ip_address(host).is_loopback
            except ValueError:
                local = False
        valid = local and endpoint.scheme in ('http', 'https') and not endpoint.username and not endpoint.password
        configured = bool(valid and os.environ.get('DATALENS_MODEL'))
    except ValueError:
        configured = False
    return {'available': configured, 'model': os.environ.get('DATALENS_MODEL') if configured else None}


@router.post('/{operation}')
def preview(operation: Literal['judge', 'drafts'], data: PreviewRequest, request: Request):
    origin = request.headers.get('origin')
    if origin and origin.rstrip('/') != str(request.base_url).rstrip('/'):
        raise HTTPException(403, 'cross_origin')
    if operation=='drafts' and data.count>5:
        raise HTTPException(422,'draft_limit')
    if not model_status()['available']:
        raise HTTPException(503, 'no_local_model')
    from .api import read_workspace
    workspace = read_workspace()['workspace']
    if not workspace or data.run != workspace['revision']:
        raise HTTPException(409, 'stale_run')
    run = workspace['runs'][-1]
    if len(set(data.ids)) != len(data.ids) or any(i not in run['ids'] for i in data.ids):
        raise HTTPException(422, 'invalid_selection')
    project = {'task': run['task'], 'datasets': [workspace['versions'][i] for i in data.ids]}
    try:
        if operation == 'judge':
            return models.judge(project, data.count, 42, allow_remote=False)
        return models.drafts(project, data.count, allow_remote=False)
    except (ValueError, KeyError, IndexError, TypeError, OSError) as exc:
        raise HTTPException(502, 'inference_failed') from exc


class GoldRef(BaseModel):
    dataset: str
    line: int = Field(ge=1)


class GoldRequest(BaseModel):
    run: int = Field(ge=1)
    rows: list[GoldRef] = Field(min_length=30, max_length=50)


@router.post('/gold/score')
def score_gold(data: GoldRequest, request: Request):
    origin=request.headers.get('origin')
    if origin and origin.rstrip('/')!=str(request.base_url).rstrip('/'):
        raise HTTPException(403,'cross_origin')
    if not model_status()['available']:
        raise HTTPException(503,'no_local_model')
    from .api import read_workspace
    from .judge_stats import estimated_length
    workspace=read_workspace()['workspace']
    if not workspace or data.run!=workspace['revision']:
        raise HTTPException(409,'stale_run')
    ids=set(workspace['runs'][-1]['ids'])
    seen=set()
    samples=[]
    for ref in data.rows:
        key=(ref.dataset,ref.line)
        if key in seen or ref.dataset not in ids:
            raise HTTPException(422,'invalid_gold_reference')
        seen.add(key)
        rows=workspace['versions'][ref.dataset]['rows']
        if ref.line>len(rows):
            raise HTTPException(422,'invalid_gold_reference')
        row=rows[ref.line-1]
        length=estimated_length(row)
        samples.append((ref.model_dump(),row,{'intent':row.get('intent') or 'unlabeled',
            'estimated_tokens':length,'token_bin':'≤64' if length<=64 else '65–256' if length<=256 else '>256'}))
    try:
        return models.score_selected(samples, False, None, {'method':'fixed gold references','population':len(samples)})
    except (ValueError,KeyError,IndexError,TypeError,OSError) as exc:
        raise HTTPException(502,'inference_failed') from exc
