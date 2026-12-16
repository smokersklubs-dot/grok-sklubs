"""Isolated CI only: actual Docker process recovery, no production authority."""
import json
import os
from pathlib import Path
import sys
import uuid
from native_broker import docker, private_root, inspect_kernel_envelope
from runtime_guard import recover_once, worker_lock

def main(root,image):
    private_root(root)
    job=str(uuid.uuid4())
    directory=root/job
    directory.mkdir(mode=0o700)
    for name in ("in","out"):
        (directory/name).mkdir(mode=0o700)
    cid=None
    try:
        # Fixed disposable process in the existing worker image; no customer data.
        cid=docker(["create","--name","cm07-"+job,"--label","sklubot.cm07.job="+job,
                    "--pull","never","--network","none","--read-only","--restart","no",
                    "--user","10001:10001","--cap-drop","ALL",
                    "--security-opt","no-new-privileges","--cpus","1","--memory","2g","--memory-swap","2g",
                    "--pids-limit","128","--mount","type=bind,src="+str(directory/"in")+",dst=/input,readonly",
                    "--mount","type=bind,src="+str(directory/"out")+",dst=/out",
                    "--entrypoint","/bin/sleep",image,"120"])
        docker(["start",cid])
        def running():
            return json.loads(docker(["inspect","--type","container",cid]))[0]["State"]["Running"]
        assert running()
        pid=json.loads(docker(["inspect","--type","container",cid]))[0]["State"]["Pid"]
        kernel=inspect_kernel_envelope(cid,pid)
        assert kernel["memoryMaxBytes"]==2147483648 and kernel["swapMaxBytes"]==0
        assert kernel["cpuQuotaUs"]==kernel["cpuPeriodUs"] and kernel["pidsMax"]==128
        with worker_lock(root) as held:
            assert held
            assert recover_once(root,image)=={"state":"broker-active","stopped":0}
            assert running()
        assert recover_once(root,image)=={"state":"quarantined","stopped":1}
        assert running() is False
        assert recover_once(root,image)=={"state":"quarantined","stopped":1}
        print(json.dumps({"actualDockerStop":True,"exclusiveLock":True,
                          "retainedContainer":True,"syntheticWorkload":True,
                          "kernelEnvelope":kernel,
                          "productionQualified":False}))
    finally:
        if cid:docker(["rm","-f",cid])

if __name__=="__main__":
    main(Path(sys.argv[1]),sys.argv[2])
