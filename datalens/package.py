"""Reproducible, portable source export. Never include user data, deployment identity, or the export itself."""
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
from .engine import ROOT
def archive_bytes():
    out=BytesIO()
    roots=['README.md','README.en.md','LICENSE','CHANGELOG.md','requirements.txt','requirements-dev.txt','requirements-models.txt','requirements-validation.txt','Dockerfile','docs','package.json','datalens','scripts','tests','dist']
    allowed={'.py','.js','.mjs','.css','.svg','.html','.txt','.md','.json','.csv'}
    with ZipFile(out,'w') as archive:
        files=[]
        for name in roots:
            path=ROOT/name
            files.extend((p for p in path.rglob('*') if p.is_file()) if path.is_dir() else [path])
        for p in sorted(files):
            if not p.is_file() or p.is_symlink() or '__pycache__' in p.parts or ROOT/'dist/downloads' in p.parents:
                continue
            screenshot = p.parent == ROOT/'docs/images' and p.suffix == '.png'
            if (p.suffix not in allowed and p.name not in ('Dockerfile','LICENSE')
                    and p != ROOT/'dist/vendor/duckdb/database.wasm.gz' and not screenshot):
                continue
            item=ZipInfo('datalens-ai/'+p.relative_to(ROOT).as_posix(),(2026,1,1,0,0,0))
            item.compress_type=ZIP_DEFLATED
            archive.writestr(item,p.read_bytes())
    return out.getvalue()
if __name__=='__main__':
    path=ROOT/'dist/downloads/datalens-ai.zip'
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(archive_bytes())
    print(path)
