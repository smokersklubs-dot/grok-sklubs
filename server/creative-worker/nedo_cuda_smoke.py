"""Operator-only synthetic NeDO CUDA qualification; no install or user data.
Run in a dedicated offline container with a verified checkout and reviewed dependencies.
External supervisor must enforce GPU/CPU/RAM/disk limits and kill the entire container."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import time

REV="5f9e94f583e08d7ce4c195ea3aca3c5883dafaa4"
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--source",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--weights-sha256",required=True)
    a=p.parse_args()
    src=a.source.resolve();out=a.out.resolve()
    if out.exists() or not out.parent.is_dir() or src in out.parents:
        raise ValueError("fresh separate output required")
    def git(*args):
        return subprocess.check_output(["git","-C",str(src),*args],text=True,timeout=10).strip()
    if git("rev-parse","HEAD")!=REV or git("status","--porcelain","--untracked-files=all"):
        raise ValueError("unverified source")
    weights=src/"checkpoints/2026-12-05.pt"
    if weights.stat().st_size>64*1024*1024 or hashlib.sha256(weights.read_bytes()).hexdigest()!=a.weights_sha256:
        raise ValueError("weight integrity")
    import torch
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA unavailable")
    free,total=torch.cuda.mem_get_info()
    if free<4*1024**3:
        raise RuntimeError("insufficient free VRAM for pilot preflight")
    import yaml
    plan=yaml.safe_load((src/"examples/configs/sphere.yaml").read_text())
    plan["base_config"]=str(src/"config.yaml")
    plan["scene"].update(resolution=9,layers=1,sphere_subdivisions=2)
    plan.update(steps=12,save_stride=3,check_stride=3)
    plan["solver"]["iterations"]=5
    # Fixed synthetic plan, never user YAML or dataset. Out-of-tree config preserves clean checkout.
    out.mkdir(mode=0o700)
    cfg=out/"smoke.yaml";cfg.write_text(yaml.safe_dump(plan))
    start=time.monotonic()
    subprocess.run([sys.executable,str(src/"infer.py"),"--config",str(cfg),"--weights",str(weights),"--output",str(out/"rollout")],cwd=src,check=True,timeout=180)
    report=json.loads((out/"rollout/result.json").read_text())
    if report.get("status")!="complete" or report.get("steps")!=12:raise RuntimeError("incomplete rollout")
    import numpy as np
    f=out/"rollout/rollout.npz"
    if f.stat().st_size>32*1024**2:raise ValueError("rollout size")
    with np.load(f,allow_pickle=False) as data:
        pos=data["positions"];faces=data["faces"]
        if pos.ndim!=3 or pos.shape[0]!=5 or pos.shape[2]!=3 or not np.isfinite(pos).all() or faces.ndim!=2 or faces.shape[1]!=3 or faces.min()<0 or faces.max()>=pos.shape[1]:raise ValueError("invalid rollout")
        movement=float(np.max(np.abs(pos[-1]-pos[0])))
        if movement<=0:raise ValueError("no simulated motion")
    result={"revision":REV,"weightsSha256":a.weights_sha256,"device":torch.cuda.get_device_name(),"totalVramBytes":total,"initialFreeVramBytes":free,"seconds":time.monotonic()-start,"steps":12,"movement":movement,"productionQualified":False}
    (out/"qualification.json").write_text(json.dumps(result,indent=2))
    print(json.dumps(result))
if __name__=="__main__":main()
