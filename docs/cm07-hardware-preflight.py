"""Read-only CM07 hardware preflight, not a qualification certificate.
No network, package install, Docker mutation, credentials, hostname, serial,
user files or production payload. JSON to stdout only."""
import argparse
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import time

def small(path,limit=65536):
    with open(path,"r",encoding="ascii") as f:
        text=f.read(limit+1)
    if len(text)>limit: raise ValueError("metric too large")
    return text

def mem():
    wanted={"MemTotal","MemAvailable","SwapTotal","SwapFree"}
    result={}
    for line in small("/proc/meminfo").splitlines():
        m=re.fullmatch(r"([A-Za-z_]+):\s+(\d+)\s+kB",line)
        if m and m[1] in wanted:result[m[1]+"MiB"]=int(m[2])//1024
    return result if len(result)==4 else None

def cpu_ticks():
    parts=small("/proc/stat").splitlines()[0].split()
    if parts[0]!="cpu" or len(parts)<9:raise ValueError("invalid CPU metrics")
    v=list(map(int,parts[1:9]))
    return sum(v),v[3]+v[4]

def cpu():
    t0,i0=cpu_ticks();time.sleep(1);t1,i1=cpu_ticks()
    fraction=(i1-i0)/(t1-t0) if t1>t0 else None
    return {"logicalCpus":os.cpu_count(),"idleFraction":round(fraction,4) if fraction is not None and 0<=fraction<=1 else None}

def gpu():
    binary=shutil.which("nvidia-smi")
    if not binary:return {"status":"not-detected","devices":[]}
    try:
        # Fixed query excludes UUID, serial, running processes, users.
        p=subprocess.run([binary,"--query-gpu=index,name,memory.total,memory.free,driver_version",
                          "--format=csv,noheader,nounits"],capture_output=True,text=True,timeout=5,check=True)
        if len(p.stdout)>8192:raise ValueError("GPU report limit")
        devices=[]
        for line in p.stdout.splitlines():
            fields=[x.strip() for x in line.split(",")]
            if len(fields)!=5 or not fields[0].isdecimal() or not fields[2].isdecimal() or not fields[3].isdecimal() or not re.fullmatch(r"[A-Za-z0-9 ._()+/-]{1,120}",fields[1]) or not re.fullmatch(r"\d+(?:\.\d+){1,3}",fields[4]):
                raise ValueError("GPU report schema")
            total,free=int(fields[2]),int(fields[3])
            if not 0<=free<=total<=1048576:raise ValueError("GPU memory range")
            devices.append({"index":int(fields[0]),"model":fields[1],"totalMiB":total,"freeMiB":free,"driver":fields[4]})
        return {"status":"observed" if devices else "not-detected","devices":devices}
    except (OSError,ValueError,subprocess.SubprocessError):
        return {"status":"unavailable","devices":[]}

def storage(root):
    if root is None:return {"status":"not-checked"}
    if not root.is_absolute() or root.resolve()!=root or not root.is_dir():
        return {"status":"invalid-root"}
    st=os.statvfs(root)
    fs_type=None
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        left,sep,right=line.partition(" - ")
        if sep and len(left.split())>=6 and left.split()[4]==str(root):
            fs_type=right.split()[0]
    return {"status":"observed","dedicatedMount":os.path.ismount(root) and root.stat().st_dev!=root.parent.stat().st_dev,
            "filesystem":fs_type,"totalBytes":st.f_blocks*st.f_frsize,"availableBytes":st.f_bavail*st.f_frsize,
            "availableInodes":st.f_favail,"readOnly":bool(st.f_flag&os.ST_RDONLY),
            "projectQuotaEnforcementVerified":False}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--role",choices=("contabo","owner-pc","isolated-test"),required=True)
    p.add_argument("--worker-root",type=Path)
    p.add_argument("--source-sha",required=True)
    a=p.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}",a.source_sha):raise ValueError("exact commit required")
    if platform.system()!="Linux":raise SystemExit("Linux host required")
    report={"schema":1,"role":a.role,"declaredSourceSha":a.source_sha,"observedAtMs":time.time_ns()//1000000,
            "kernel":platform.release(),"architecture":platform.machine(),
            "cgroupV2":Path("/sys/fs/cgroup/cgroup.controllers").is_file(),
            "cpu":cpu(),"memory":mem(),"gpu":gpu(),"storage":storage(a.worker_root),
            "readOnly":True,"hardwareQualification":False,"productionQualified":False}
    print(json.dumps(report,indent=2,allow_nan=False))

if __name__=="__main__":main()
