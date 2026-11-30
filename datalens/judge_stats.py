"""Sampling design and fixed rubric for an SFT judge."""
from collections import Counter, defaultdict
import math
import random
import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

DIMENSIONS = ('instruction_following','factual_accuracy','logical_coherence','response_depth')


class Rating(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    score: Annotated[int, Field(ge=1, le=5)]
    reason: Annotated[str, StringConstraints(strip_whitespace=True,min_length=1,max_length=2000)]


class FactRating(Rating):
    score: Annotated[int, Field(ge=1, le=5)] | None


class Rubric(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    instruction_following: Rating
    factual_accuracy: FactRating
    logical_coherence: Rating
    response_depth: Rating


def estimated_length(row):
    # Count Han characters individually and approximate Latin alphanumeric chunks.
    text=' '.join(str(row.get(k) or '') for k in ('instruction','context','response'))
    pieces=re.findall(r'[\u3400-\u9fff]|[A-Za-z0-9]+|[^\s]', text)
    return sum(max(1,math.ceil(len(piece)/4)) for piece in pieces)


def stratify(pairs, limit, seed):
    rng=random.Random(seed)
    groups=defaultdict(list)
    for ref,row in pairs:
        size=estimated_length(row)
        band='≤64' if size<=64 else '65–256' if size<=256 else '>256'
        groups[(str(row.get('intent') or 'unlabeled'),band)].append((ref,row,size))
    keys=sorted(groups)
    rng.shuffle(keys)
    # Rarest nonempty strata first; random ordering resolves size ties.
    keys.sort(key=lambda k:len(groups[k]))
    sizes={k:len(groups[k]) for k in keys}
    sampled=Counter()
    chosen=[]
    for k in keys:
        rng.shuffle(groups[k])
    while len(chosen)<limit:
        active=[k for k in keys if groups[k]]
        if not active:
            break
        for k in active:
            ref,row,size=groups[k].pop()
            chosen.append((ref,row,{'intent':k[0],'token_bin':k[1],'estimated_tokens':size}))
            sampled[k]+=1
            if len(chosen)==limit:
                break
    counts=[{'intent':k[0],'token_bin':k[1],'population':sizes[k],'sampled':sampled[k]} for k in keys]
    return chosen,counts


def verbosity_adjustment(response):
    # Penalize repeated, sufficiently long complete sentences. Quoted or intentionally
    # repeated instructions may still need review; report the trigger for inspection.
    sentences=[re.sub(r'\s+', ' ', s.casefold()).strip() for s in re.split(r'[。！？.!?\n]+',response)]
    eligible=[s for s in sentences if len(s)>=18]
    repeated=len(eligible)-len(set(eligible))
    return int(repeated>0 and repeated/len(eligible)>=.25),repeated,len(eligible)
