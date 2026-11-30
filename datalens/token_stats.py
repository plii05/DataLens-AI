"""Token lengths for an explicitly selected, local Hugging Face tokenizer."""
from hashlib import sha256


class TokenStats:
    bounds = (128, 512, 2048, 8192, 32768)
    fields = ('instruction', 'context', 'response')

    def __init__(self, tokenizer, name, digest, window=None):
        self.tokenizer = tokenizer
        self.name = name
        self.digest = digest
        self.window = window
        self.samples = self.total = self.over_window = self.maximum = 0
        self.minimum = None
        self.bins = [0] * (len(self.bounds)+1)

    @classmethod
    def load(cls, path, window):
        try:
            from tokenizers import Tokenizer
        except ImportError as exc:
            raise ValueError('Install tokenizers>=0.20,<1 to read a local tokenizer.json') from exc
        raw = path.read_bytes()
        try:
            tokenizer = Tokenizer.from_str(raw.decode('utf-8'))
            tokenizer.no_truncation()
            tokenizer.no_padding()
        except Exception as exc:
            raise ValueError(f'Invalid tokenizer.json: {path.name}') from exc
        return cls(tokenizer,path.name,sha256(raw).hexdigest(),window)

    def observe(self, row):
        text = '\n'.join(row[k] for k in self.fields if row.get(k))
        count = len(self.tokenizer.encode(text, add_special_tokens=True).ids)
        self.samples += 1
        self.total += count
        self.maximum = max(self.maximum,count)
        self.minimum = count if self.minimum is None else min(self.minimum,count)
        index = next((i for i, bound in enumerate(self.bounds) if count <= bound), len(self.bounds))
        self.bins[index] += 1
        detail = {'tokens': count}
        if self.window is not None:
            detail['over_context_window'] = count > self.window
            self.over_window += int(detail['over_context_window'])
        return detail

    def report(self):
        boundaries = (0, *(n+1 for n in self.bounds))
        uppers = (*self.bounds,None)
        return {'tokenizer': self.name, 'tokenizer_sha256': self.digest, 'rows': self.samples,
                'min': self.minimum, 'max': self.maximum if self.samples else None,
                'mean': self.total/self.samples if self.samples else None, 'context_window': self.window,
                'over_context_window': self.over_window if self.window is not None else None,
                'histogram': [{'min': a, 'max': b, 'rows': c} for a,b,c in zip(boundaries,uppers,self.bins)]}
