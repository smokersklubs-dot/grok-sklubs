"""Explicit isolated XFS proof only. The workflow provisions a disposable loop file.
Never accepts a production path; caller must use an isolated runner.
"""
import errno,json,os,subprocess,sys,uuid
from pathlib import Path
from project_quota import ProjectQuota,verify_quota,HARD_BYTES,HARD_INODES

def user_write(path,mode):
    code="""import errno,os,sys
from pathlib import Path
os.fchdir(int(sys.argv[1]));p=Path('.');mode=sys.argv[2]
try:
    if mode=='bytes':
        with (p/'payload').open('wb',buffering=0) as f:
            for i in range(80):
                f.write(b'x'*(1024*1024));os.fsync(f.fileno())
    elif mode=='small':
        with (p/'small').open('wb',buffering=0) as f:
            f.write(b'x'*(1024*1024));os.fsync(f.fileno())
    else:
        for i in range(1100):
            (p/str(i)).touch(exist_ok=False)
except OSError as e:
    if e.errno!=errno.EDQUOT:raise
    print('EDQUOT')
else:print('success')
"""
    fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        return subprocess.check_output([sys.executable,"-c",code,str(fd),mode],pass_fds=(fd,),user=10001,group=10001,extra_groups=[],text=True,timeout=30).strip()
    finally:os.close(fd)

def main(root,phase):
    proof=root/".qualification.json"
    if phase=="prepare":
        q=ProjectQuota(root);results=[]
        for mode in ("bytes","small","inodes"):
            job=root/str(uuid.uuid4());job.mkdir(mode=0o755)
            out=job/"out";out.mkdir(mode=0o700)
            evidence=q.prepare(out);os.chown(out,10001,10001)
            result=user_write(out,mode)
            assert result==("success" if mode=="small" else "EDQUOT")
            results.append({"job":job.name,"mode":mode,"projectId":evidence["projectId"],"result":result})
        proof.write_text(json.dumps(results));proof.chmod(0o600)
        print(json.dumps({"persistentQuotaInitial":results,"productionQualified":False}))
    elif phase=="reopen":
        results=json.loads(proof.read_text())
        for item in results:
            e=verify_quota(root,root/item["job"]/"out",item["projectId"])
            assert e["hardBytes"]==HARD_BYTES and e["hardInodes"]==HARD_INODES
        print(json.dumps({"persistentQuotaAfterRemount":True,"projects":len(results),"hardBytes":HARD_BYTES,"hardInodes":HARD_INODES,"productionQualified":False}))
    else:raise ValueError("phase")
if __name__=="__main__":
    if len(sys.argv)!=4 or sys.argv[1]!="--isolated-ci":raise SystemExit("isolated CI only")
    main(Path(sys.argv[2]),sys.argv[3])
