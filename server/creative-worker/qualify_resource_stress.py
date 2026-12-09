"""CM07.20.9 isolated CI resource qualification.

Never run on production. Fixed disposable workloads, no external input or
network. CPU load lasts at most 18 seconds; memory denial uses a separate
64 MiB container. The tmpfs test is not a persistent tenant storage quota.
"""
import json
from pathlib import Path
import re
import sys
import time
import uuid
from native_broker import docker, inspect_kernel_envelope, HEX

CPU_LOAD = """
import multiprocessing as mp
import time
def burn():
    end=time.monotonic()+15
    while time.monotonic()<end:
        pass
if __name__=="__main__":
    data=bytearray(128*1024*1024)
    for i in range(0,len(data),4096):
        data[i]=1
    workers=[mp.Process(target=burn) for _ in range(2)]
    for p in workers:p.start()
    for p in workers:p.join()
"""
OOM_LOAD = """
import time
# Allow the host to inspect the live cgroup before forcing a bounded allocation.
time.sleep(3)
data=bytearray(128*1024*1024)
for i in range(0,len(data),4096):
    data[i]=1
"""
STORAGE_LOAD = """
import errno
try:
    with open('/quota/probe','wb',buffering=0) as f:
        for i in range(24):
            f.write(b'x'*(1024*1024))
except OSError as e:
    if e.errno != errno.ENOSPC:
        raise
    print('bounded-storage-enospc',flush=True)
else:
    raise RuntimeError('storage limit not enforced')
"""

def state(cid):
    rows=json.loads(docker(["inspect","--type","container",cid]))
    if len(rows)!=1 or rows[0]["Id"]!=cid:
        raise RuntimeError("container identity mismatch")
    return rows[0]["State"]

def cg_path(cid,pid):
    text=Path("/proc",str(pid),"cgroup").read_text().strip()
    if not text.startswith("0::/"):
        raise RuntimeError("cgroup v2 required")
    parts=text[4:].split("/")
    if any(p in ("",".","..") for p in parts) or parts[-1] not in (cid,"docker-"+cid+".scope"):
        raise RuntimeError("cgroup identity mismatch")
    root=Path("/sys/fs/cgroup").joinpath(*parts)
    if root.resolve(strict=True)!=root or str(pid) not in (root/"cgroup.procs").read_text().split():
        raise RuntimeError("cgroup membership mismatch")
    return root

def cpu_sample(root):
    fields=dict(line.split() for line in (root/"cpu.stat").read_text().splitlines())
    return int(fields["usage_usec"]),int(fields["nr_throttled"])

def create(image,memory,code,extra=()):
    if not re.fullmatch(r"sha256:[a-f0-9]{64}",image):
        raise ValueError("pinned image required")
    name="cm07-stress-"+str(uuid.uuid4())
    cid=docker(["create","--name",name,"--pull","never","--network","none",
                "--read-only","--restart","no","--user","10001:10001",
                "--cap-drop","ALL","--security-opt","no-new-privileges",
                "--cpus","1","--memory",memory,"--memory-swap",memory,
                "--pids-limit","128","--entrypoint","/usr/bin/python3",
                *extra,image,"-B","-c",code])
    if not HEX.fullmatch(cid):
        raise RuntimeError("unverified container")
    return cid

def wait_exit(cid,seconds):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        s=state(cid)
        if s["Status"] in ("exited","dead") and not s["Running"]:
            return s
        time.sleep(.2)
    raise RuntimeError("qualification workload timeout")

def cpu_and_memory(image):
    cid=create(image,"2g",CPU_LOAD)
    try:
        docker(["start",cid])
        time.sleep(2)
        s=state(cid)
        if not s["Running"]:
            raise RuntimeError("CPU workload did not remain active")
        pid=s["Pid"];envelope=inspect_kernel_envelope(cid,pid)
        root=cg_path(cid,pid)
        start=time.monotonic();usage0,throttle0=cpu_sample(root)
        time.sleep(5)
        usage1,throttle1=cpu_sample(root);elapsed=time.monotonic()-start
        memory=int((root/"memory.current").read_text())
        if cg_path(cid,pid)!=root or inspect_kernel_envelope(cid,pid)!=envelope:
            raise RuntimeError("cgroup changed during measurement")
        ratio=(usage1-usage0)/(elapsed*1e6)
        if not .40<=ratio<=1.15 or throttle1<=throttle0:
            raise RuntimeError("CPU quota not demonstrated under contention")
        if not 128*1024*1024<=memory<=2147483648:
            raise RuntimeError("bounded allocation not observed")
        if wait_exit(cid,20)["ExitCode"]!=0:
            raise RuntimeError("CPU qualification failed")
        return {"cpuCoresObserved":round(ratio,3),"sampleSeconds":round(elapsed,3),
                "throttledPeriodsDelta":throttle1-throttle0,"memoryCurrentBytes":memory,
                "kernelEnvelope":envelope}
    finally:
        docker(["rm","-f",cid])

def oom(image):
    cid=create(image,"64m",OOM_LOAD)
    try:
        docker(["start",cid])
        before=state(cid)
        if not before["Running"] or before["Pid"]<=0:
            raise RuntimeError("OOM workload not observable before allocation")
        root=cg_path(cid,before["Pid"])
        maximum=int((root/"memory.max").read_text().strip())
        swap=int((root/"memory.swap.max").read_text().strip())
        if maximum!=64*1024*1024 or swap!=0:
            raise RuntimeError("unexpected OOM cgroup envelope")
        s=wait_exit(cid,15)
        # Docker's OOM notification and exit notification may be asynchronous.
        # Do not retry the workload or accept exit 137 alone as OOM proof.
        deadline=time.monotonic()+3
        while s["ExitCode"]==137 and s["OOMKilled"] is not True and time.monotonic()<deadline:
            time.sleep(.2)
            s=state(cid)
        evidence={"memoryLimitBytes":maximum,"swapMaxBytes":swap,
                  "oomKilled":s["OOMKilled"],"exitCode":s["ExitCode"]}
        if s["OOMKilled"] is not True or s["ExitCode"]!=137 or s["Running"]:
            print("OOM qualification evidence: "+json.dumps(evidence),file=sys.stderr,flush=True)
            raise RuntimeError("cgroup OOM denial not demonstrated")
        return evidence
    finally:
        docker(["rm","-f",cid])

def storage(image):
    cid=create(image,"64m",STORAGE_LOAD,("--tmpfs","/quota:rw,noexec,nosuid,nodev,size=16m,mode=1777"))
    try:
        docker(["start",cid]);s=wait_exit(cid,15)
        if s["ExitCode"]!=0 or "bounded-storage-enospc" not in docker(["logs",cid]):
            raise RuntimeError("bounded tmpfs storage denial not demonstrated")
        return {"tmpfsLimitBytes":16*1024*1024,"enospc":True,"persistentTenantQuota":False}
    finally:
        docker(["rm","-f",cid])

if __name__=="__main__":
    if len(sys.argv)!=3 or sys.argv[1]!="--isolated-ci":
        raise SystemExit("explicit isolated CI qualification required")
    image=sys.argv[2]
    print(json.dumps({"cpu":cpu_and_memory(image),"oom":oom(image),"storage":storage(image),
                      "syntheticWorkload":True,"productionQualified":False}),flush=True)
