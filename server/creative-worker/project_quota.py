"""CM07 hard per-job XFS project quota on an operator-provisioned dedicated filesystem.
No partitioning, formatting, mounting or deletion in the runtime. No ID reuse.
Linux x86_64 UAPI: linux/fs.h and linux/dqblk_xfs.h. Fail closed on any mismatch.
Tenant aggregate accounting remains in the existing application queue.
"""
import ctypes
import errno
import fcntl
import os
from pathlib import Path
import re
import sqlite3
import stat
import struct
from native_broker import private_root

HARD_BYTES=64*1024*1024
HARD_INODES=1024
PROJECT_MIN=100000
PROJECT_MAX=2147483647
FSGET=0x801c581f
FSSET=0x401c5820
PROJINHERIT=0x200
PROJECT_FLAGS=0x30
JOB=re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
libc=ctypes.CDLL(None,use_errno=True)
libc.quotactl.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_void_p]
libc.quotactl.restype=ctypes.c_int

def device(root):
    private_root(root)
    if os.geteuid()!=0 or not os.path.ismount(root) or root.stat().st_dev==root.parent.stat().st_dev:
        raise ValueError("dedicated root-owned filesystem required")
    # Restrict to simple mount paths, not escaped mountinfo names or arbitrary devices.
    if not re.fullmatch(r"/[A-Za-z0-9_./-]+",str(root)):
        raise ValueError("unsupported mount path")
    matches=[]
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        left,sep,right=line.partition(" - ")
        if not sep: continue
        fields=left.split();fs=right.split()
        if len(fields)>=6 and fields[4]==str(root) and len(fs)>=3 and fs[0]=="xfs":
            matches.append(fs[1])
    if len(matches)!=1 or not matches[0].startswith("/dev/"):
        raise ValueError("dedicated XFS mount required")
    source=matches[0]
    st=os.stat(source)
    if not stat.S_ISBLK(st.st_mode) or st.st_rdev!=root.stat().st_dev:
        raise ValueError("mount device identity mismatch")
    return source

def ctl(source,op,project,buffer):
    # QCMD(Q_XGETQSTATV/GETQUOTA/SETQLIM, PRJQUOTA)
    command=((0x5800+op)<<8)|2
    arg=(ctypes.c_char*len(buffer)).from_buffer(buffer)
    if libc.quotactl(command,os.fsencode(source),project,arg)!=0:
        e=ctypes.get_errno()
        raise OSError(e,os.strerror(e))
    return buffer

def enforcement(source):
    data=bytearray(160);data[0]=1
    ctl(source,8,0,data)
    if data[0]!=1 or struct.unpack_from("=H",data,2)[0]&PROJECT_FLAGS!=PROJECT_FLAGS:
        raise ValueError("XFS project accounting/enforcement disabled")

def get_limits(source,project):
    data=ctl(source,3,project,bytearray(112))
    version,flags,_,ident=struct.unpack_from("=bBHI",data)
    if version!=1 or not flags&2 or ident!=project:
        raise ValueError("project quota identity mismatch")
    hard,soft,ihard,isoft,used,inodes=struct.unpack_from("=6Q",data,8)
    return {"hardBytes":hard*512,"hardInodes":ihard,"usedBytes":used*512,"usedInodes":inodes,
            "softBytes":soft*512,"softInodes":isoft}

def set_limits(source,project):
    data=bytearray(112)
    struct.pack_into("=bBHI",data,0,1,2,15,project)
    struct.pack_into("=4Q",data,8,HARD_BYTES//512,0,HARD_INODES,0)
    ctl(source,4,project,data)

def attributes(fd):
    b=bytearray(28)
    fcntl.ioctl(fd,FSGET,b,True)
    return b

def verify_quota(root,out,project):
    if out.parent.parent!=root or out.name!="out" or out.resolve()!=out:
        raise ValueError("invalid output identity")
    source=device(root);enforcement(source)
    fd=os.open(out,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        if os.fstat(fd).st_dev!=root.stat().st_dev:
            raise ValueError("unexpected output mount")
        flags,_,_,actual,_=struct.unpack_from("=5I",attributes(fd))
        if actual!=project or not flags&PROJINHERIT:
            raise ValueError("project inheritance missing")
        limits=get_limits(source,project)
        if limits["hardBytes"]!=HARD_BYTES or limits["hardInodes"]!=HARD_INODES or limits["softBytes"] or limits["softInodes"]:
            raise ValueError("quota envelope mismatch")
        return {"projectId":project,**limits,"enforced":True}
    finally:os.close(fd)

class ProjectQuota:
    def __init__(self,root):
        self.root=Path(root)
        enforcement(device(self.root))
        self.db=self.root/".cm07-project-quota.sqlite"
        if self.db.exists() or self.db.is_symlink():
            s=self.db.lstat()
            if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or s.st_nlink!=1 or s.st_mode&0o077:
                raise ValueError("unsafe quota registry")
        else:
            fd=os.open(self.db,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600);os.close(fd)
        with sqlite3.connect(self.db) as db:
            db.execute("PRAGMA journal_mode=DELETE")
            db.execute("PRAGMA synchronous=FULL")
            db.execute("CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY AUTOINCREMENT,job TEXT UNIQUE NOT NULL)")
    def prepare(self,out):
        out=Path(out)
        job=out.parent.name
        if not JOB.fullmatch(job) or out.parent.parent!=self.root or out.name!="out" or out.resolve()!=out or any(out.iterdir()):
            raise ValueError("fresh output directory required")
        source=device(self.root);enforcement(source)
        # Allocate once before touching the quota. Failure retains the ID forever.
        with sqlite3.connect(self.db) as db:
            db.execute("PRAGMA synchronous=FULL")
            seq=db.execute("INSERT INTO projects(job) VALUES(?)",(job,)).lastrowid
        project=PROJECT_MIN+seq
        if project>PROJECT_MAX:raise ValueError("project quota IDs exhausted")
        try:
            old=get_limits(source,project)
        except OSError as e:
            if e.errno not in (errno.ENOENT,errno.ESRCH):raise
        else:
            if any(old.values()):raise ValueError("project ID already in use")
        set_limits(source,project)
        fd=os.open(out,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        try:
            st=os.fstat(fd)
            if st.st_uid!=0 or st.st_dev!=self.root.stat().st_dev:
                raise ValueError("unexpected output owner/device")
            b=attributes(fd)
            flags,_,_,previous,_=struct.unpack_from("=5I",b)
            if previous!=0 or flags&PROJINHERIT:
                raise ValueError("existing project inheritance")
            struct.pack_into("=I",b,0,flags|PROJINHERIT)
            struct.pack_into("=I",b,12,project)
            fcntl.ioctl(fd,FSSET,b)
        finally:os.close(fd)
        return verify_quota(self.root,out,project)
