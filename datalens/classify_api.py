"""Read-only inference with a server-configured local sentence encoder."""
import os
from functools import lru_cache
from pathlib import Path
from threading import Lock

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

router = APIRouter(prefix='/api/classification')
_lock = Lock()


class Label(BaseModel):
    label: str = Field(min_length=1, max_length=60)
    text: str = Field(min_length=1, max_length=500)


class ClassificationRequest(BaseModel):
    labels: list[Label] = Field(min_length=1, max_length=1000)
    texts: list[str] = Field(min_length=1, max_length=128)


@lru_cache(maxsize=1)
def encoder(path):
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(path, local_files_only=True, trust_remote_code=False)


@router.post('')
def classify(data: ClassificationRequest, request: Request):
    origin=request.headers.get('origin')
    if origin and origin.rstrip('/') != str(request.base_url).rstrip('/'):
        raise HTTPException(403,'Cross-origin request denied')
    path=os.getenv('DATALENS_EMBEDDING_MODEL','')
    if not path or not Path(path).is_dir():
        raise HTTPException(503,'Set DATALENS_EMBEDDING_MODEL to an installed encoder directory')
    if any(len(text)>6000 for text in data.texts):
        raise HTTPException(422,'Text exceeds 6000 characters')
    try:
        with _lock:
            model = encoder(str(Path(path).resolve()))
            vectors = model.encode([l.text for l in data.labels]+data.texts,
                                   normalize_embeddings=True, convert_to_numpy=True)
        split = len(data.labels)
        similarities = vectors[split:] @ vectors[:split].T
        return {'method':'local:'+Path(path).name, 'scores':[
            [{'label':label.label,'score':min(1,max(0,float(score)))} for label,score in zip(data.labels,row)]
            for row in similarities]}
    except (ImportError,OSError,RuntimeError,ValueError) as exc:
        raise HTTPException(503,'Local encoder could not run') from exc
