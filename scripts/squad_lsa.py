"""Count provisional neighbours in a fixed, in-domain SQuAD question sample."""
import json
import sys
import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

prompts = json.load(sys.stdin)
terms = TfidfVectorizer(sublinear_tf=True, ngram_range=(1, 2), min_df=2, stop_words='english')
tfidf = terms.fit_transform(prompts)
projection = TruncatedSVD(n_components=128, n_iter=7, random_state=42).fit_transform(tfidf)
vectors = normalize(projection)
usable = np.linalg.norm(vectors, axis=1) > 0
above = {0.90: 0, 0.95: 0, 0.98: 0}
for offset in range(0, len(prompts), 128):
    scores = vectors[offset:offset+128] @ vectors[:offset+128].T
    # Keep one maximum per question among earlier distinct prompts.
    for i, row in enumerate(scores, offset):
        if i and usable[i]:
            top = float(row[:i].max())
            for threshold in above:
                above[threshold] += int(top >= threshold)
print(json.dumps(dict(distinct=len(prompts), nonzero=int(usable.sum()), candidates=above)))
