#!/usr/bin/env python3
"""Read-only operator tool: stream each known original ZIP exactly once, verify full SHA and size,
then atomically write a private block-hash receipt. No downloads to disk, R2 writes, token logs or
public access. Network verification requires the explicit --verify-flat option. A failed verification
never creates a partial receipt. Use only after scope, quotas and account identity are approved."""
import argparse, hashlib, json, os, re, tempfile
from pathlib import Path
from urllib.request import build_opener, HTTPRedirectHandler, Request

BLOCK = 4 * 1024 * 1024
LEDGER = Path(__file__).parent / 'higgsfield-recovery' / 'recovery-ledger.json'
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def expected_archives():
    rows = json.loads(LEDGER.read_text())['archiveIndex']
    rows = [r for r in rows if re.fullmatch(r'fin03-original-[a-z0-9-]+', r['name']) and r['name'] not in ('fin03-original-assembly-proof', 'fin03-original-crops-48')]
    if len(rows) != 40 or len({r['artifactId'] for r in rows}) != 40 or sum(r['bytes'] for r in rows) != 4510587224:
        raise ValueError('Unexpected original archive ledger.')
    return rows

def verify_stream(stream, expected_bytes, expected_sha):
    whole=hashlib.sha256(); blocks=[]; total=0
    while total<expected_bytes:
        want=min(BLOCK,expected_bytes-total); parts=[]; received=0
        while received<want:
            data=stream.read(want-received)
            if not data: raise ValueError('Archive shorter than ledger.')
            parts.append(data); received+=len(data)
        content=b''.join(parts); total+=len(content); whole.update(content); blocks.append(hashlib.sha256(content).hexdigest())
    if stream.read(1) or total!=expected_bytes or whole.hexdigest()!=expected_sha:
        raise ValueError('Archive size or SHA-256 does not match ledger.')
    return blocks

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-flat', action='store_true', required=True)
    parser.add_argument('--receipt', type=Path, required=True)
    args=parser.parse_args()
    account=os.environ.get('CLOUDFLARE_ACCOUNT_ID',''); bucket=os.environ.get('COMPANIONS_R2_BUCKET',''); token=os.environ.get('CLOUDFLARE_API_TOKEN','')
    if not re.fullmatch('[a-f0-9]{32}',account) or not re.fullmatch('[a-z0-9-]{3,63}',bucket) or not token: raise ValueError('Explicit account, bucket and read-only credential are required.')
    target=args.receipt.absolute()
    if target.exists() or target.is_symlink() or not target.parent.is_dir() or target.parent.stat().st_mode & 0o077: raise ValueError('Receipt destination must be new in a private operator directory.')
    base=f'https://api.cloudflare.com/client/v4/accounts/{account}/r2/buckets/{bucket}/objects/'
    results=[]; opener=build_opener(NoRedirect())
    for r in expected_archives():
        sha=r['sha256'].removeprefix('sha256:'); name=f"{r['artifactId']}-{r['name']}.zip"; flat='originals/fin03/'+name; canonical=f'originals/fin03/sha256/{sha}/{name}'
        if not re.fullmatch('[a-f0-9]{64}',sha) or not re.fullmatch(r'\d+-fin03-original-[a-z0-9-]+\.zip',name): raise ValueError('Invalid archive metadata.')
        with opener.open(Request(base+flat,headers={'Authorization':'Bearer '+token}),timeout=60) as response:
            if response.status!=200: raise ValueError('Expected full object response.')
            blocks=verify_stream(response,r['bytes'],sha)
        results.append({'canonicalKey':canonical,'flatKey':flat,'sha256':sha,'bytes':r['bytes'],'blocks':blocks})
    payload={'schemaVersion':1,'account':account,'bucket':bucket,'chunkBytes':BLOCK,'archives':results}
    fd,tmp=tempfile.mkstemp(dir=target.parent,prefix='.flat-proof-')
    try:
        with os.fdopen(fd,'w') as f: json.dump(payload,f,separators=(',',':')); f.flush(); os.fsync(f.fileno())
        os.link(tmp,target)  # refuses overwrite even in a race
    finally: os.unlink(tmp)
    print('Verified 40/40 full archives. Private receipt created; no R2 writes.')
if __name__=='__main__': main()
