import argparse
import json
from pathlib import Path
from .engine import ROOT, evaluate

def main():
    parser=argparse.ArgumentParser(description='DataLens AI 离线数据选型与验收')
    sub=parser.add_subparsers(dest='action',required=True)
    serve=sub.add_parser('serve',help='启动单用户本机工作台')
    serve.add_argument('--port',type=int,default=8000)
    run=sub.add_parser('evaluate',help='评估标准化候选文件，不带文件时使用演示数据')
    run.add_argument('input',type=Path,nargs='?')
    run.add_argument('--out',type=Path)
    sub.add_parser('experiment',help='运行离线检索与近重复对照实验')
    check=sub.add_parser('verify',help='校验训练包的文件、行级来源、数量及切分')
    check.add_argument('archive',type=Path)
    args=parser.parse_args()
    if args.action=='serve':
        import uvicorn
        uvicorn.run('datalens.api:app',host='127.0.0.1',port=args.port)
    elif args.action=='verify':
        from .verify import VerificationError, verify
        try:
            print(json.dumps(verify(args.archive),ensure_ascii=False,indent=2))
        except VerificationError as exc:
            parser.error(str(exc))
    elif args.action=='experiment':
        from .experiment import experiments
        print(json.dumps(experiments(),ensure_ascii=False,indent=2))
    else:
        path=args.input or ROOT/'dist/data/procurement-demo.json'
        data=json.loads(path.read_text(encoding='utf-8'))
        result=evaluate(data)
        if args.out: args.out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        for r in result['results']:
            print(f"{r['key']}  {r['status']:6}  unique={len(r['valid'])}  overlap={r['excluded']['overlap']}  score={r['score']}")
if __name__=='__main__':main()
