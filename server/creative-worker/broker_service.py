"""CM07.16 private native worker service. No public listener or Docker socket in app.
The operator must inject the actual Contabo authority on its existing private DB.
No automatic retry. An absent stop receipt is NOT proof of stop."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import select
import socket
import socketserver
import stat
import threading
import time
from native_broker import run_reserved, private_root, docker
from verify_output import verify
from worker import parse
from runtime_guard import worker_lock, storage_guard, inventory

JOB=re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
ID=re.compile(r"[A-Za-z0-9_-]{1,128}")
MAX_REQUEST=16384
MAX_FILE=24*1024*1024
MAX_REPLY=34*1024*1024

def job_id(x):
    if not isinstance(x,str) or not JOB.fullmatch(x): raise ValueError("invalid job")
    return x

def read_regular(path, maximum):
    # All ancestors are in a root-private tree; worker must already be stopped.
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or not 1<=s.st_size<=maximum: raise ValueError("invalid artifact")
        with os.fdopen(os.dup(fd),"rb") as f: data=f.read(maximum+1)
        if len(data)!=s.st_size: raise ValueError("changed artifact")
        return data
    finally: os.close(fd)

class Broker:
    def __init__(self,authority,root,image,run=run_reserved,absence=None,*,worker_id="contabo-linux"):
        private_root(root)
        if not re.fullmatch(r"sha256:[0-9a-f]{64}",image): raise ValueError("image pin required")
        if not isinstance(worker_id,str) or not ID.fullmatch(worker_id):raise ValueError("invalid worker identity")
        self.worker_id=worker_id
        self.authority,self.root,self.image,self.runner=authority,root,image,run
        self.absence=absence or (lambda job:docker(["ps","-a","--no-trunc","--filter","label=sklubot.cm07.job="+job,"--format","{{.ID}}"])=="")
        self.lock=threading.Lock()
        self.active={}
        self.storage_check=None
        self.output_quota=None
    def receipt(self,job):
        path=self.root/job/"broker-receipt.json"
        if path.parent.is_symlink(): raise ValueError("unsafe root")
        receipt=json.loads(read_regular(path,8192))
        if receipt.get("job")!=job or receipt.get("stopConfirmed") is not True or receipt.get("removed") is not True or self.absence(job) is not True:
            raise ValueError("stop unconfirmed")
        return receipt
    def run(self,job,lease,raw,disconnected):
        if not isinstance(lease,dict) or set(lease)!={"id","jobId","workerId","expiresAt"} or lease["jobId"]!=job or lease["workerId"]!=self.worker_id or not isinstance(lease["id"],str) or not ID.fullmatch(lease["id"]):
            raise ValueError("lease mismatch")
        if type(lease["expiresAt"]) is not int or len(raw)>8192: raise ValueError("invalid input")
        p=parse(raw)
        if p["format"]!="glb" or p["operation"] not in ("blender-render","blender-cloth","godot-export"): raise ValueError("unsupported operation")
        cancel,done=threading.Event(),threading.Event()
        with self.lock:
            if len(self.active)>=1 or job in self.active or (self.root/job).exists(): raise ValueError("busy or ambiguous job")
            if self.storage_check is not None: self.storage_check()
            self.active[job]=(cancel,done)
        try:
            extra={"output_quota":self.output_quota} if self.output_quota is not None else {}
            if self.worker_id!="contabo-linux":extra["worker_id"]=self.worker_id
            result=self.runner(self.authority,self.root,self.image,lease,raw,cancelled=lambda:cancel.is_set() or disconnected(),**extra)
            if result.get("job")!=job or result.get("stopConfirmed") is not True or result.get("removed") is not True or self.absence(job) is not True:
                raise ValueError("stop unconfirmed")
            if result.get("inputSha256")!=hashlib.sha256(raw).hexdigest(): raise ValueError("input mismatch")
            data=json.dumps({**result,"operation":p["operation"],"format":p["format"]},allow_nan=False).encode()
            if len(data)>8192: raise ValueError("receipt limit")
            path=self.root/job/"broker-receipt.json"
            fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
            with os.fdopen(fd,"wb") as f:
                f.write(data);f.flush();os.fsync(f.fileno())
            fd=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY)
            try: os.fsync(fd)
            finally: os.close(fd)
            return {"exitCode":0 if result.get("state")=="completed" else 1}
        finally:
            done.set()
            with self.lock: self.active.pop(job,None)
    def stop(self,job):
        with self.lock: active=self.active.get(job)
        if active:
            active[0].set()
            if not active[1].wait(7): return False
        try: self.receipt(job);return True
        except Exception: return False
    def manifest(self,job):
        receipt=self.receipt(job)
        if receipt.get("state")!="completed": raise ValueError("no completed artifact")
        root=self.root/job/"out"
        actual=verify(root,receipt["inputSha256"],receipt["operation"],receipt["format"])
        if actual["manifestSha256"]!=receipt.get("manifestSha256") or actual["bytes"]>MAX_FILE: raise ValueError("artifact mismatch")
        raw=read_regular(root/"manifest.json",65536)
        if hashlib.sha256(raw).hexdigest()!=actual["manifestSha256"]: raise ValueError("manifest changed")
        return raw
    def artifact(self,job,name):
        raw=self.manifest(job)
        m=json.loads(raw)
        entries=[a for a in m["artifacts"] if a["path"]==name]
        if len(entries)!=1: raise ValueError("not in manifest")
        a=entries[0]
        if not isinstance(name,str) or name not in ("scene.blend","model.glb","preview.png","game/project.godot","game/main.tscn","game/main.gd"): raise ValueError("unknown artifact")
        data=read_regular(self.root/job/"out"/name,min(MAX_FILE,a["bytes"]))
        if len(data)!=a["bytes"] or hashlib.sha256(data).hexdigest()!=a["sha256"]: raise ValueError("artifact changed")
        return data

def make_handler(broker,token):
    if not re.fullmatch(r"[!-~]{32,128}",token): raise ValueError("invalid token")
    class Handler(socketserver.StreamRequestHandler):
        def handle(self):
            self.connection.settimeout(4)
            try:
                line=self.rfile.readline(MAX_REQUEST+1)
                if len(line)>MAX_REQUEST or not line.endswith(b"\n"): raise ValueError("request limit")
                def pairs(xs):
                    d={}
                    for k,v in xs:
                        if k in d: raise ValueError("duplicate key")
                        d[k]=v
                    return d
                p=json.loads(line,object_pairs_hook=pairs)
                if not isinstance(p,dict) or not isinstance(p.get("token"),str) or not hmac.compare_digest(p["token"].encode(),token.encode()): raise ValueError("unauthorized")
                op,job=p.get("op"),job_id(p.get("jobId"))
                def disconnected():
                    try:
                        readable,_,_=select.select([self.connection],[],[],0)
                        return bool(readable) # EOF or extra bytes: cancel
                    except OSError: return True
                common={"token","op","jobId"}
                if op=="run" and set(p)==common|{"lease","input"}:
                    result=broker.run(job,p["lease"],base64.b64decode(p["input"],validate=True),disconnected)
                elif op=="stop" and set(p)==common:
                    result=broker.stop(job)
                elif op=="manifest" and set(p)==common:
                    result=base64.b64encode(broker.manifest(job)).decode()
                elif op=="artifact" and set(p)==common|{"name"}:
                    result=base64.b64encode(broker.artifact(job,p["name"])).decode()
                else: raise ValueError("unknown operation")
                reply=json.dumps({"ok":True,"value":result},separators=(",",":")).encode()+b"\n"
                if len(reply)>MAX_REPLY: raise ValueError("reply limit")
            except Exception:
                reply=b'{"ok":false,"error":"broker-refused"}\n'
            try: self.wfile.write(reply)
            except OSError: pass
    return Handler

class Server(socketserver.ThreadingMixIn,socketserver.UnixStreamServer):
    daemon_threads=False
    block_on_close=True
    request_queue_size=8
    def __init__(self,*args):
        self.slots=threading.BoundedSemaphore(4)
        super().__init__(*args)
    def process_request(self,request,address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request);return
        try: super().process_request(request,address)
        except BaseException: self.slots.release();raise
    def process_request_thread(self,*args):
        try: super().process_request_thread(*args)
        finally: self.slots.release()

def serve(broker,path,group,token,*,storage_limit_bytes=0):
    # Host service only; test fixtures may construct Server directly.
    # Require an explicit bounded filesystem and refuse to serve after an
    # interrupted worker until the operator reconciles the durable journals.
    p=Path(path)
    if os.geteuid()!=0 or not p.is_absolute() or p.parent.resolve()!=p.parent: raise ValueError("operator socket required")
    s=p.parent.stat()
    if s.st_uid!=0 or s.st_mode&0o022 or not stat.S_ISDIR(s.st_mode) or p.exists() or p.is_symlink(): raise ValueError("unsafe socket")
    with worker_lock(broker.root) as acquired:
        if not acquired: raise RuntimeError("worker runtime already locked")
        if inventory(broker.root,broker.image): raise RuntimeError("interrupted worker requires reconciliation")
        broker.storage_check=lambda:storage_guard(broker.root,storage_limit_bytes)
        broker.storage_check()
        from project_quota import ProjectQuota
        broker.output_quota=ProjectQuota(broker.root).prepare
        with Server(str(p),make_handler(broker,token)) as server:
            os.chown(p,0,group);os.chmod(p,0o660)
            try: server.serve_forever()
            finally: p.unlink(missing_ok=True)
        # No new worker service while any old handler may still launch.
        # The normal service must run in its own supervised process.


def bind_central_authority(root, image, db, snapshot, *, cpu_cap=0, ram_cap=0):
    """CM07.17-19 host-only assembly of the existing broker and Contabo authority.
    Operator installs the trusted Contabo power modules on the Python import path.
    Both processes must use the SAME root-private DB, snapshot and envelope.
    No listener is started here. Zero capacity remains the default. GPU is unsupported.
    This assembly is a staging candidate, not permission to enable production.
    """
    from creative_leases import Authority, load_power_snapshot

    if os.geteuid() != 0:
        raise ValueError("operator binding required")
    private_root(root)
    db, snapshot = Path(db), Path(snapshot)
    for p in (db, snapshot):
        if not p.is_absolute() or p.parent.resolve() != p.parent:
            raise ValueError("absolute protected authority path required")
        private_root(p.parent)
        if p.is_symlink():
            raise ValueError("unsafe authority file")
        if p.exists():
            s = p.lstat()
            if not stat.S_ISREG(s.st_mode) or s.st_uid != 0 or s.st_mode & 0o077:
                raise ValueError("unsafe authority file")
    if db == snapshot or root in db.parents or root in snapshot.parents:
        raise ValueError("separate authority and worker storage required")
    if not db.exists() or not snapshot.exists():
        raise ValueError("initialize central authority and telemetry first")
    # The central authority verifies the envelope already stored in the database
    # and fails closed if telemetry is missing, stale or not admissible.
    authority = Authority(str(db), lambda: load_power_snapshot(str(snapshot)),
                          cpu_cap=cpu_cap, ram_cap=ram_cap)
    return Broker(authority, root, image)


def bind_remote_broker(root,image,*,worker_id,generation,control_socket,control_token,operator_enable=False):
    """Reuse the existing broker over an operator-provisioned private Unix tunnel.
    Independent central observation and stop verification are mandatory; no deployment."""
    from remote_authority import RemoteAuthority
    if operator_enable is not True or os.geteuid()!=0 or worker_id=="contabo-linux":
        raise ValueError("remote binding disabled")
    private_root(root)
    return Broker(RemoteAuthority(control_socket,control_token,worker_id,generation),root,image,worker_id=worker_id)
