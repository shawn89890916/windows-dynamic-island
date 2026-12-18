"""Build-time only: consume exact released wardrobe bytes; no end-user network or shell execution."""
import argparse, hashlib, json, os, pathlib, re, tempfile, urllib.request, zipfile
root=pathlib.Path(__file__).resolve().parents[1]
runtime=root/'src-tauri/coopanion-runtime'
lock=json.loads((runtime/'photo-release.lock.json').read_text())
target=runtime/'web'
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as stream:
        for b in iter(lambda:stream.read(1<<20),b''):h.update(b)
    return h.hexdigest()
def release_gate():
    # The Windows channel sometimes uses a non-latest tag; the "latest" redirect is not a parity check.
    urls='https://api.github.com/repos/shawn89890916/Coopanion/releases?per_page=100&page='
    versions=[]
    for page in range(1,21):
        headers={'Accept':'application/vnd.github+json','User-Agent':'Island-Windows-photo-parity'}
        if os.environ.get('PARITY_GITHUB_API_TOKEN'):headers['Authorization']='Bearer '+os.environ['PARITY_GITHUB_API_TOKEN']
        with urllib.request.urlopen(urllib.request.Request(urls+str(page),headers=headers),timeout=45) as rsp: releases=json.load(rsp)
        for rel in releases:
            tag=rel['tag_name'];m=re.fullmatch(r'starry-wolf-(\d+\.\d+\.\d+)',tag)
            if not m or rel['draft'] or rel['prerelease']:continue
            if any(a['name']=='Starry-Wolf-'+m[1]+'-win-x64-portable.zip' for a in rel['assets']):
                versions.append((tuple(map(int,m[1].split('.'))),tag))
        if len(releases)<100:break
    else:raise SystemExit('Release list incomplete')
    if not versions or max(versions)[1]!=lock['release']:raise SystemExit('Windows standalone parity pin is stale or unavailable; review new release first')
def run():
    parser=argparse.ArgumentParser();parser.add_argument('--zip',type=pathlib.Path);parser.add_argument('--check-channel',action='store_true');arg=parser.parse_args()
    if arg.check_channel:release_gate()
    if all((target/n).is_file() and digest(target/n)==v for n,v in lock['files'].items()):return
    with tempfile.TemporaryDirectory() as tmp:
        archive=arg.zip or pathlib.Path(tmp)/'runtime.zip'
        if not arg.zip:
            with urllib.request.urlopen(lock['archive_url'],timeout=120) as src, archive.open('wb') as dst:
                for part in iter(lambda:src.read(1<<20),b''):
                    if dst.tell()+len(part)>lock['archive_bytes']:raise SystemExit('Unexpected download size')
                    dst.write(part)
        if archive.stat().st_size!=lock['archive_bytes'] or digest(archive)!=lock['archive_sha256']:raise SystemExit('Wrong standalone archive')
        with zipfile.ZipFile(archive) as z:
            for name,expected in lock['files'].items():
                member=z.getinfo(lock['web_prefix']+name)
                if member.file_size>32<<20:raise SystemExit('Oversized '+name)
                data=z.read(member)
                if hashlib.sha256(data).hexdigest()!=expected:raise SystemExit('Wrong bytes: '+name)
                out=target/name;out.parent.mkdir(parents=True,exist_ok=True)
                with tempfile.NamedTemporaryFile(dir=out.parent,delete=False) as f:f.write(data)
                os.replace(f.name,out)
if __name__=='__main__':run()
