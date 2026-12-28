#!/usr/bin/env python3
"""Read-only operator tool: stream each known original ZIP exactly once, verify full SHA and size,
then atomically write a private block-hash receipt. No downloads to disk, R2 writes, token logs or
public access. Network verification requires the explicit --verify-flat option. A failed verification
never creates a partial receipt. Use only after scope, quotas and account identity are approved."""
import argparse, hashlib, hmac, json, os, re, tempfile, time
from datetime import datetime, timezone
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
    whole=hashlib.sha256(); blocks=[]; total=0; deadline=time.monotonic()+1800
    while total<expected_bytes:
        want=min(BLOCK,expected_bytes-total); parts=[]; received=0
        while received<want:
            if time.monotonic()>deadline: raise ValueError('Archive verification timed out.')
            data=stream.read(want-received)
            if not data or len(data)>want-received: raise ValueError('Archive length does not match ledger.')
            parts.append(data); received+=len(data)
        content=b''.join(parts); total+=len(content); whole.update(content); blocks.append(hashlib.sha256(content).hexdigest())
    if stream.read(1) or total!=expected_bytes or whole.hexdigest()!=expected_sha:
        raise ValueError('Archive size or SHA-256 does not match ledger.')
    return blocks

def read_scope(env):
    """Dedicated S3 credentials, same precedence and exact scope as the runtime."""
    mode=env.get('COMPANIONS_R2_TRANSPORT','').strip().lower()
    names=('COMPANIONS_R2_S3_ACCOUNT_ID','COMPANIONS_R2_S3_BUCKET','COMPANIONS_R2_S3_ACCESS_KEY_ID','COMPANIONS_R2_S3_SECRET_ACCESS_KEY')
    if mode=='s3' or any(env.get(n) for n in names):
        account,bucket,access,secret=(env.get(n,'').strip() for n in names)
        if mode not in ('','s3') or not re.fullmatch('[a-f0-9]{32}',account) or not re.fullmatch('[a-z0-9][a-z0-9-]{1,61}[a-z0-9]',bucket) or not re.fullmatch('[a-zA-Z0-9]{16,128}',access) or not re.fullmatch('[a-fA-F0-9]{64}',secret):
            raise ValueError('Incomplete or conflicting bucket-scoped S3 configuration.')
        return {'mode':'s3','account':account,'bucket':bucket,'access':access,'secret':secret}
    account=env.get('CLOUDFLARE_ACCOUNT_ID',''); bucket=env.get('COMPANIONS_R2_BUCKET',''); token=env.get('CLOUDFLARE_API_TOKEN','')
    if mode not in ('','rest') or not re.fullmatch('[a-f0-9]{32}',account) or not re.fullmatch('[a-z0-9-]{3,63}',bucket) or not token:
        raise ValueError('Explicit account, bucket and read-only credential are required.')
    return {'mode':'rest','account':account,'bucket':bucket,'token':token}

def s3_headers(host,uri,access,secret,now,region='auto',byte_range=None):
    """Pure AWS SigV4 GET signer. Optional range for official known-answer test only."""
    stamp=now.strftime('%Y%m%dT%H%M%SZ'); day=stamp[:8]
    empty=hashlib.sha256(b'').hexdigest()
    headers={'host':host,'x-amz-content-sha256':empty,'x-amz-date':stamp}
    if byte_range is not None: headers['range']=byte_range
    signed=';'.join(sorted(headers)); canonical_headers=''.join(f'{k}:{headers[k]}\n' for k in sorted(headers))
    canonical='\n'.join(('GET',uri,'',canonical_headers,signed,empty))
    scope=f'{day}/{region}/s3/aws4_request'
    to_sign='\n'.join(('AWS4-HMAC-SHA256',stamp,scope,hashlib.sha256(canonical.encode()).hexdigest()))
    key=('AWS4'+secret).encode()
    for value in (day,region,'s3','aws4_request'): key=hmac.digest(key,value.encode(),'sha256')
    signature=hmac.digest(key,to_sign.encode(),'sha256').hex()
    headers['Authorization']=f'AWS4-HMAC-SHA256 Credential={access}/{scope},SignedHeaders={signed},Signature={signature}'
    return headers

def archive_request(scope,flat):
    if not re.fullmatch(r'originals/fin03/\d+-fin03-original-[a-z0-9-]+\.zip',flat): raise ValueError('Invalid flat archive key.')
    account,bucket=scope['account'],scope['bucket']
    if scope['mode']=='s3':
        host=f'{account}.r2.cloudflarestorage.com'; uri=f'/{bucket}/{flat}'
        return Request(f'https://{host}{uri}',headers=s3_headers(host,uri,scope['access'],scope['secret'],datetime.now(timezone.utc)),method='GET')
    return Request(f'https://api.cloudflare.com/client/v4/accounts/{account}/r2/buckets/{bucket}/objects/{flat}',headers={'Authorization':'Bearer '+scope['token']},method='GET')

def build_receipt(scope,opener,rows):
    # Validate the entire allowlist before any request; callers provide only the pinned ledger.
    todo=[]; seen=set()
    for r in rows:
        sha=r['sha256'].removeprefix('sha256:'); name=f"{r['artifactId']}-{r['name']}.zip"; flat='originals/fin03/'+name; canonical=f'originals/fin03/sha256/{sha}/{name}'
        if not re.fullmatch('[a-f0-9]{64}',sha) or not re.fullmatch(r'\d+-fin03-original-[a-z0-9-]+\.zip',name) or type(r['bytes']) is not int or not 0<r['bytes']<=1024**3 or flat in seen: raise ValueError('Invalid archive metadata.')
        seen.add(flat);todo.append((sha,flat,canonical,r['bytes']))
    results=[]
    for sha,flat,canonical,length in todo:
        with opener.open(archive_request(scope,flat),timeout=60) as response:
            if response.status!=200: raise ValueError('Expected full object response.')
            declared=response.headers.get('Content-Length')
            if declared is not None and (not declared.isdecimal() or int(declared)!=length): raise ValueError('Archive size does not match ledger.')
            blocks=verify_stream(response,length,sha)
        results.append({'canonicalKey':canonical,'flatKey':flat,'sha256':sha,'bytes':length,'blocks':blocks})
    return {'schemaVersion':1,'account':scope['account'],'bucket':scope['bucket'],'chunkBytes':BLOCK,'archives':results}

def check_target(target):
    if target.exists() or target.is_symlink() or not target.parent.is_dir() or target.parent.is_symlink() or target.parent.stat().st_mode & 0o077: raise ValueError('Receipt destination must be new in a private operator directory.')

def write_receipt(target,payload):
    check_target(target)
    fd,tmp=tempfile.mkstemp(dir=target.parent,prefix='.flat-proof-')
    try:
        os.fchmod(fd,0o600)
        with os.fdopen(fd,'w') as f: json.dump(payload,f,separators=(',',':')); f.flush(); os.fsync(f.fileno())
        os.link(tmp,target)  # refuses overwrite even in a race
    finally: os.unlink(tmp)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-flat', action='store_true', required=True)
    parser.add_argument('--receipt', type=Path, required=True)
    args=parser.parse_args()
    try:
        scope=read_scope(os.environ);target=args.receipt.absolute();check_target(target)
        payload=build_receipt(scope,build_opener(NoRedirect()),expected_archives())
        write_receipt(target,payload)
    except Exception:
        # Never echo HTTP errors, credentials, signing headers or paths supplied by the operator.
        parser.exit(1,'Verification failed. Check scope, private destination and archive integrity; no new receipt published.\n')
    print('Verified 40/40 full archives. Private receipt created; no R2 writes.')
if __name__=='__main__': main()
