"""Actual Docker via native broker socket. Synthetic authority, not central production proof."""
import base64
import hashlib
import json
import os
from pathlib import Path
import socket
import sys
import threading
import uuid
from broker_service import Broker,Server,make_handler
class FixtureAuthority:
    def __init__(self):self.phase={}
    def renew(self,client,job,worker,lease):return {"id":lease} if self.phase.get(job) not in ("released",) else None
    def mark_launch(self,client,job,worker,lease):
        assert job not in self.phase
        self.phase[job]="launch"
    def mark_stopped(self,client,job,worker,lease,proof):
        assert self.phase[job]=="launch" and proof({"job":job,"lease":lease})
        self.phase[job]="stopped"
def main(root,image):
    authority=FixtureAuthority();broker=Broker(authority,root,image)
    path=str(root/"qualification.sock");token="s"*32
    with Server(path,make_handler(broker,token)) as server:
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        def request(op,job,**extra):
            with socket.socket(socket.AF_UNIX) as s:
                s.settimeout(180);s.connect(path)
                s.sendall(json.dumps({"token":token,"op":op,"jobId":job,**extra}).encode()+b"\n")
                with s.makefile("rb") as f: return json.loads(f.readline())
        try:
            job=str(uuid.uuid4())
            raw=json.dumps({"version":1,"operation":"blender-render","shape":"sphere","color":"#aaccee","size":128,"frames":4,"format":"glb"}).encode()
            lease={"id":"qualification","jobId":job,"workerId":"contabo-linux","expiresAt":9999999999999}
            assert request("run",job,lease=lease,input=base64.b64encode(raw).decode())=={"ok":True,"value":{"exitCode":0}}
            assert authority.phase[job]=="stopped"
            assert request("stop",job)=={"ok":True,"value":True}
            m=base64.b64decode(request("manifest",job)["value"]);manifest=json.loads(m)
            assert manifest["inputSha256"]==hashlib.sha256(raw).hexdigest()
            for a in manifest["artifacts"]:
                b=base64.b64decode(request("artifact",job,name=a["path"])["value"])
                assert len(b)==a["bytes"] and hashlib.sha256(b).hexdigest()==a["sha256"]
            assert request("artifact",job,name="../broker-receipt.json")["ok"] is False
            assert request("stop",str(uuid.uuid4()))=={"ok":True,"value":False}
            assert request("manifest",job,token="bad")["ok"] is False
            assert request("run",job,lease=lease,input=base64.b64encode(raw).decode())["ok"] is False
            print(json.dumps({"nativeSocketDocker":True,"syntheticAuthority":True,"files":len(manifest["artifacts"]),"manifestSha256":hashlib.sha256(m).hexdigest(),"productionQualified":False}))
        finally:
            server.shutdown();thread.join(timeout=3)
if __name__=="__main__":main(Path(sys.argv[1]),sys.argv[2])
