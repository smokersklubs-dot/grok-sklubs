import hashlib, importlib.util, io, unittest, stat, tempfile, os, json, re
from unittest.mock import patch
from datetime import datetime, timezone
from pathlib import Path
spec=importlib.util.spec_from_file_location('verify',Path(__file__).with_name('verify-fin03-flat-proof.py')); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
class Verify(unittest.TestCase):
    def test_exact_stream_and_bounded_blocks(self):
        data=b'a'*m.BLOCK+b'b'*17; sha=hashlib.sha256(data).hexdigest()
        self.assertEqual(m.verify_stream(io.BytesIO(data),len(data),sha),[hashlib.sha256(data[:m.BLOCK]).hexdigest(),hashlib.sha256(data[m.BLOCK:]).hexdigest()])
    def test_wrong_hash_short_long(self):
        sha=hashlib.sha256(b'xx').hexdigest()
        for data in (b'x',b'xy',b'xxx'):
            with self.assertRaises(ValueError): m.verify_stream(io.BytesIO(data),2,sha)
    def test_exact_original_allowlist(self):
        rows=m.expected_archives();self.assertEqual(len(rows),40);self.assertEqual(sum(r['bytes'] for r in rows),4510587224)
        size_map=dict((k,int(v)) for k,v in re.findall(r'"(originals/fin03/sha256/[^"]+)": (\d+)',(Path(__file__).parents[2]/'server/src/companion-archive-sizes.ts').read_text()))
        expected={f"originals/fin03/sha256/{r['sha256'].removeprefix('sha256:')}/{r['artifactId']}-{r['name']}.zip":r['bytes'] for r in rows}
        self.assertEqual(expected,size_map)
    def test_s3_official_aws_signature(self):
        h=m.s3_headers('examplebucket.s3.amazonaws.com','/test.txt','AKIAIOSFODNN7EXAMPLE','wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',datetime(2013,5,24,tzinfo=timezone.utc),'us-east-1','bytes=0-9')
        self.assertEqual(h['Authorization'],'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
    def test_scope_and_no_fallback(self):
        self.assertEqual(m.read_scope(LEGACY)['mode'],'rest')
        s=m.read_scope(ENV);self.assertEqual(s['mode'],'s3');self.assertNotIn('token',s)
        for bad in ({'COMPANIONS_R2_TRANSPORT':'s3'},{**ENV,'COMPANIONS_R2_S3_SECRET_ACCESS_KEY':''},{**ENV,'COMPANIONS_R2_TRANSPORT':'rest'},{**ENV,'COMPANIONS_R2_S3_ACCOUNT_ID':'other/path'},{'COMPANIONS_R2_S3_BUCKET':'foo'}):
            with self.assertRaises(ValueError): m.read_scope({**LEGACY,**bad})
    def test_all_40_fixture_archives_and_atomic_private_receipt(self):
        rows,payloads=fixtures();op=FakeOpener(payloads)
        scope=m.read_scope(ENV);receipt=m.build_receipt(scope,op,rows)
        self.assertEqual(len(receipt['archives']),40);self.assertEqual(len(op.calls),40)
        self.assertEqual(receipt['account'],ENV['COMPANIONS_R2_S3_ACCOUNT_ID']);self.assertEqual(receipt['bucket'],ENV['COMPANIONS_R2_S3_BUCKET'])
        for request,row in zip(op.calls,receipt['archives']):
            self.assertEqual(request.method,'GET');self.assertEqual(request.full_url,f"https://{receipt['account']}.r2.cloudflarestorage.com/{receipt['bucket']}/{row['flatKey']}")
            self.assertTrue(request.get_header('Authorization').startswith('AWS4-HMAC-SHA256 Credential='));self.assertNotIn(ENV['COMPANIONS_R2_S3_SECRET_ACCESS_KEY'],str(request.header_items()));self.assertIsNone(request.get_header('Range'))
            self.assertEqual(row['blocks'],[row['sha256']])
        with tempfile.TemporaryDirectory() as d:
            target=Path(d)/'receipt.json';m.write_receipt(target,receipt)
            self.assertEqual(stat.S_IMODE(target.stat().st_mode),0o600);self.assertEqual(json.loads(target.read_text()),receipt)
            with self.assertRaises(ValueError):m.write_receipt(target,{})
            self.assertEqual(list(Path(d).iterdir()),[target])
    def test_failed_or_wrong_archive_no_receipt_and_no_rest_retry(self):
        rows,payloads=fixtures()
        for faulty in ('corrupt','denied','redirect','long'):
            op=FakeOpener(payloads,faulty)
            with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,ENV,clear=True),patch.object(m,'expected_archives',return_value=rows),patch.object(m,'build_opener',return_value=op),patch('sys.argv',['verify','--verify-flat','--receipt',str(Path(d)/'receipt.json')]),patch('sys.stderr',new_callable=io.StringIO) as err:
                with self.assertRaises(SystemExit) as exc:m.main()
                self.assertEqual(exc.exception.code,1);self.assertEqual(list(Path(d).iterdir()),[]);self.assertEqual(len(op.calls),1)
                self.assertNotIn(ENV['COMPANIONS_R2_S3_SECRET_ACCESS_KEY'],err.getvalue())
    def test_legacy_verified_and_reject_bad_key_before_any_request(self):
        rows,payloads=fixtures();op=FakeOpener(payloads)
        receipt=m.build_receipt(m.read_scope(LEGACY),op,rows[:1]);self.assertEqual(len(receipt['archives']),1)
        self.assertTrue(op.calls[0].full_url.startswith('https://api.cloudflare.com/'));self.assertEqual(op.calls[0].get_header('Authorization'),'Bearer legacy-secret')
        op=FakeOpener(payloads)
        with self.assertRaises(ValueError):m.build_receipt(m.read_scope(ENV),op,[*rows[:1],{**rows[1],'name':'../bad'}])
        self.assertEqual(op.calls,[])

LEGACY={'CLOUDFLARE_ACCOUNT_ID':'a'*32,'COMPANIONS_R2_BUCKET':'legacy-assets','CLOUDFLARE_API_TOKEN':'legacy-secret'}
ENV={**LEGACY,'COMPANIONS_R2_TRANSPORT':'s3','COMPANIONS_R2_S3_ACCOUNT_ID':'b'*32,'COMPANIONS_R2_S3_BUCKET':'ollobu-assets','COMPANIONS_R2_S3_ACCESS_KEY_ID':'c'*32,'COMPANIONS_R2_S3_SECRET_ACCESS_KEY':'d'*64}
def fixtures():
    rows=[];payloads={}
    for i,r in enumerate(m.expected_archives()):
        content=f'fixture {i}'.encode();rows.append({**r,'bytes':len(content),'sha256':hashlib.sha256(content).hexdigest()});payloads[f"{r['artifactId']}-{r['name']}.zip"]=content
    return rows,payloads
class FakeResponse(io.BytesIO):
    def __init__(self,data,status=200):super().__init__(data);self.status=status;self.headers={'Content-Length':str(len(data))}
class FakeOpener:
    def __init__(self,payloads,fault=None):self.payloads=payloads;self.calls=[];self.fault=fault
    def open(self,request,timeout):
        self.calls.append(request);data=self.payloads[request.full_url.split('/')[-1]]
        if self.fault=='corrupt':data=b'x'*len(data)
        if self.fault=='long':data+=b'x'
        return FakeResponse(data,{'denied':403,'redirect':302}.get(self.fault,200))
if __name__=='__main__': unittest.main()
