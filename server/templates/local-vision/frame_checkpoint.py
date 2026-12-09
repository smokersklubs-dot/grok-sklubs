"""Qualification-only frame cache. Caller must hold exclusive private job-directory ownership.
No scheduler, remote execution, or production admission is implemented here.
"""
import hashlib, json, os, re, tempfile
from pathlib import Path

MAX_FRAME_BYTES=20_000_000
MAX_FRAMES=120

def digest(data):
    return hashlib.sha256(data).hexdigest()

def atomic_write(path,data):
    fd,tmp=tempfile.mkstemp(prefix=".frame-",dir=path.parent)
    try:
        with os.fdopen(fd,"wb") as f:
            f.write(data);f.flush();os.fsync(f.fileno())
        os.replace(tmp,path)
        dfd=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY)
        try: os.fsync(dfd)
        finally: os.close(dfd)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)

class FrameCheckpoint:
    def __init__(self,root,identity,count):
        self.root=Path(root)
        if self.root.is_symlink() or not self.root.is_dir(): raise ValueError("PRIVATE_JOB_DIRECTORY_REQUIRED")
        if type(count) is not int or not 1<=count<=MAX_FRAMES: raise ValueError("FRAME_COUNT_LIMIT")
        if not isinstance(identity,str) or not re.fullmatch("[a-f0-9]{64}",identity): raise ValueError("JOB_IDENTITY")
        self.count=count
        self.manifest=self.root/"frames.json"
        self.state={"version":1,"identity":identity,"count":count,"frames":{}}
        if self.manifest.is_symlink(): raise ValueError("MANIFEST_SYMLINK")
        if self.manifest.exists():
            with self.manifest.open("rb") as f: raw=f.read(65537)
            if len(raw)>65536: raise ValueError("MANIFEST_LIMIT")
            old=json.loads(raw)
            if not isinstance(old,dict) or any(old.get(k)!=self.state[k] for k in ("version","identity","count")): raise ValueError("JOB_IDENTITY_MISMATCH")
            frames=old.get("frames")
            if not isinstance(frames,dict) or len(frames)>count: raise ValueError("MANIFEST_SCHEMA")
            for k,v in frames.items():
                if k not in {str(i) for i in range(count)} or not isinstance(v,str) or not re.fullmatch("[a-f0-9]{64}",v): raise ValueError("MANIFEST_SCHEMA")
            self.state["frames"]=frames
        else: self.persist()

    def persist(self):
        atomic_write(self.manifest,json.dumps(self.state,sort_keys=True).encode())

    def path(self,index):
        if type(index) is not int or not 0<=index<self.count: raise ValueError("FRAME_INDEX")
        return self.root/f"frame-{index:06d}.png"

    def read(self,index):
        p=self.path(index)
        expected=self.state["frames"].get(str(index))
        if not expected or p.is_symlink() or not p.is_file(): return None
        with p.open("rb") as f: data=f.read(MAX_FRAME_BYTES+1)
        if not data or len(data)>MAX_FRAME_BYTES or digest(data)!=expected: return None
        return data

    def save(self,index,data):
        p=self.path(index)
        if not isinstance(data,bytes) or not data or len(data)>MAX_FRAME_BYTES: raise ValueError("FRAME_BYTES")
        atomic_write(p,data)
        self.state["frames"][str(index)]=digest(data)
        self.persist()
