"""CM07.17-19 cross-repository qualification, never a production launcher.

Run as root on an isolated Linux qualification host, with the trusted Contabo
power directory on PYTHONPATH. Uses the real central Authority and Unix
protocol, separate SQLite connections, and the existing broker assembly.
Telemetry is deliberately synthetic. Optional --image-id adds actual Docker
execution via the existing broker. No production capacity or service is used.
"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import socket
import socketserver
import tempfile
import threading
import time
import uuid

from broker_service import bind_central_authority, Server, make_handler
from creative_leases import Authority, load_power_snapshot
from creative_lease_service import make_handler as central_handler
from power_manager import Config, creative_snapshot, publish_creative_snapshot

def request(path, token, op, job, **extra):
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(180 if op == "run" else 10)
        s.connect(str(path))
        s.sendall(json.dumps({"token":token,"op":op,"jobId":job,**extra}).encode()+b"\n")
        with s.makefile("rb") as f:
            return json.loads(f.readline())

def main(image=None):
    if os.geteuid()!=0:
        raise RuntimeError("isolated root qualification required")
    with tempfile.TemporaryDirectory(prefix="cm07-central-") as directory:
        root=Path(directory)
        state=root/"state";state.mkdir(mode=0o700)
        work=root/"work";work.mkdir(mode=0o700)
        db=state/"authority.sqlite"
        snapshot=state/"power.json"
        cfg=Config({"POWER_HOST_CPUS":"12","POWER_STABLE_CPUS":"4",
                    "POWER_BOOST_CPUS":"4","POWER_RESERVE_CPUS":"4"})
        def telemetry(guard_state="green", age=0):
            now=time.time_ns()//1_000_000-age
            caps={"guard":{"enabled":True,"state":guard_state,"sampled_at_ms":now,
                           "sample_interval_ms":5000,"idle":0.8,"mem_available_gib":24}}
            publish_creative_snapshot(snapshot,creative_snapshot(cfg,caps,4,4,12,now))
        os.umask(0o077)
        telemetry()
        a=Authority(str(db),lambda:load_power_snapshot(str(snapshot)),cpu_cap=1,ram_cap=2048)
        broker=bind_central_authority(work,image or "sha256:"+"0"*64,db,snapshot,
                                      cpu_cap=1,ram_cap=2048)
        try:
            bind_central_authority(work,image or "sha256:"+"0"*64,db,snapshot)
        except ValueError:
            pass
        else:
            raise AssertionError("mismatched authority envelope accepted")
        cpath=root/"central.sock";bpath=root/"broker.sock"
        ct="c"*32;bt="b"*32
        with socketserver.UnixStreamServer(str(cpath),central_handler(a,"sklubot",ct)) as cs, Server(str(bpath),make_handler(broker,bt)) as bs:
            threads=[threading.Thread(target=x.serve_forever,daemon=True) for x in (cs,bs)]
            for t in threads:t.start()
            try:
                def acquire(job):
                    return request(cpath,ct,"acquire",job,workerId="contabo-linux",cpu=1,ramMiB=2048)
                def lease_op(op,job,lease):
                    return request(cpath,ct,op,job,workerId="contabo-linux",leaseId=lease["id"])
                job,other=str(uuid.uuid4()),str(uuid.uuid4())
                telemetry("red")
                assert acquire(job)=={"ok":True,"value":None}
                telemetry(age=60000)
                assert acquire(job)=={"ok":True,"value":None}
                telemetry()
                lease=acquire(job)["value"];assert lease and lease["jobId"]==job
                assert broker.authority.usage()==(1,2048)
                assert acquire(other)=={"ok":True,"value":None}
                assert request(cpath,bt,"acquire",other,workerId="contabo-linux",cpu=1,ramMiB=2048)["ok"] is False
                telemetry("orange")
                assert lease_op("renew",job,lease)=={"ok":True,"value":None}
                assert broker.authority.usage()==(1,2048)
                telemetry()
                assert lease_op("release",job,lease)=={"ok":True,"value":True}
                assert broker.authority.usage()==(0,0)
                lease=acquire(other)["value"];assert lease
                if image:
                    raw=json.dumps({"version":1,"operation":"blender-render","shape":"sphere","color":"#aaccee","size":128,"frames":4,"format":"glb"}).encode()
                    done=threading.Event()
                    def refresh():
                        while not done.wait(2):telemetry()
                    heartbeat=threading.Thread(target=refresh,daemon=True);heartbeat.start()
                    try:
                        assert request(bpath,bt,"run",other,lease=lease,input=base64.b64encode(raw).decode())=={"ok":True,"value":{"exitCode":0}}
                        assert request(bpath,bt,"stop",other)=={"ok":True,"value":True}
                        manifest=json.loads(base64.b64decode(request(bpath,bt,"manifest",other)["value"]))
                        assert manifest["inputSha256"]==hashlib.sha256(raw).hexdigest()
                        for entry in manifest["artifacts"]:
                            data=base64.b64decode(request(bpath,bt,"artifact",other,name=entry["path"])["value"])
                            assert len(data)==entry["bytes"] and hashlib.sha256(data).hexdigest()==entry["sha256"]
                    finally:
                        done.set();heartbeat.join(timeout=3)
                else:
                    # Exercise the actual persisted launch fence without Docker.
                    args=("sklubot",other,"contabo-linux",lease["id"])
                    broker.authority.mark_launch(*args)
                    assert lease_op("release",other,lease)["ok"] is False
                    assert a.usage()==(1,2048)
                    # No fabricated stop receipt: leave the isolated test lease held.
                if image:
                    assert lease_op("release",other,lease)=={"ok":True,"value":True}
                    assert a.usage()==(0,0)
                print(json.dumps({"realCentralAuthority":True,"sharedDatabase":True,
                                  "privateUnixProtocol":True,"syntheticTelemetry":True,
                                  "realDocker":bool(image),"productionQualified":False}))
            finally:
                for s in (cs,bs):s.shutdown()
                for t in threads:t.join(timeout=3)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--qualification",action="store_true",required=True)
    p.add_argument("--image-id")
    args=p.parse_args()
    main(args.image_id)
