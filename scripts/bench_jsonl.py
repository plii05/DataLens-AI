"""Generate a deterministic JSONL throughput fixture without buffering the batch."""
import argparse
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('path',type=Path)
    parser.add_argument('--rows',type=int,default=100_000)
    args=parser.parse_args()
    if args.rows<1:
        parser.error('rows must be positive')
    intents=['refund','shipping','account','billing']
    with args.path.open('x',encoding='utf-8') as stream:
        for index in range(args.rows):
            sample=index-1 if index>0 and index%20==0 else index
            row=dict(id=f'synthetic-{index}',instruction=f'Please check support ticket {sample}',
                     response=f'Open the details for ticket {sample}.',intent=intents[sample%4],language='en')
            stream.write(json.dumps(row,separators=(',',':'))+'\n')


if __name__=='__main__':
    main()
