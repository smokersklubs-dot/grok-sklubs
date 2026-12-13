"""Host-only client of the central remote lifecycle controller. No public TCP,
shared SQLite, user payload, arbitrary command or stop assertion on the wire."""
import json,re,socket,time
from pathlib import Path
ID=re.compile(r"[A-Za-z0-9_-]{1,128}")
HEX=re.compile(r"[a-f0-9]{64}")
MAX=4096
class RemoteAuthority:
    def __init__(self,path,token,worker,generation):
        if (not isinstance(path,(str,Path)) or not re.fullmatch(r"/[A-Za-z0-9_/-]+\.sock",str(path))
                or len(str(path))>100 or not isinstance(token,str) or not re.fullmatch(r"[!-~]{32,128}",token)
                or not isinstance(worker,str) or not ID.fullmatch(worker) or worker=="contabo-linux"
                or not isinstance(generation,str) or not HEX.fullmatch(generation)):
            raise ValueError("invalid remote authority config")
        self.path,self.token,self.worker,self.generation=str(path),token,worker,generation
    def request(self,op,client,job,worker,lease):
        if client!="sklubot" or worker!=self.worker or not all(isinstance(v,str) and ID.fullmatch(v) for v in (job,lease)):
            raise ValueError("remote authority identity")
        body=json.dumps({"op":op,"token":self.token,"jobId":job,"workerId":worker,
                         "leaseId":lease,"generation":self.generation},separators=(",",":")).encode()+b"\n"
        if len(body)>MAX:raise ValueError("frame limit")
        deadline=time.monotonic()+2.5
        with socket.socket(socket.AF_UNIX) as s:
            s.settimeout(2.5);s.connect(self.path)
            s.settimeout(max(.001,deadline-time.monotonic()));s.sendall(body)
            response=bytearray()
            while True:
                left=deadline-time.monotonic()
                if left<=0:raise TimeoutError("remote authority deadline")
                s.settimeout(left)
                chunk=s.recv(min(4096,MAX+1-len(response)))
                if not chunk:break
                response.extend(chunk)
                if len(response)>MAX:raise ValueError("response limit")
        if not response.endswith(b"\n") or response.count(b"\n")!=1:
            raise ValueError("remote authority frame")
        def pairs(xs):
            d={}
            for k,v in xs:
                if k in d:raise ValueError("duplicate key")
                d[k]=v
            return d
        value=json.loads(response,object_pairs_hook=pairs)
        if not isinstance(value,dict) or set(value)!={"ok","value"} or value["ok"] is not True:
            raise ValueError("remote authority refused")
        return value["value"]
    def renew(self,client,job,worker,lease):
        value=self.request("renew",client,job,worker,lease)
        if value is None:return None
        now=time.time_ns()//1000000
        if (not isinstance(value,dict) or set(value)!={"id","jobId","workerId","expiresAt"}
                or value["id"]!=lease or value["jobId"]!=job or value["workerId"]!=worker
                or type(value["expiresAt"]) is not int or not now<value["expiresAt"]<=now+120000):
            raise ValueError("remote lease mismatch")
        return value
    def mark_launch(self,client,job,worker,lease):
        if self.request("launch",client,job,worker,lease) is not True:
            raise ValueError("launch not acknowledged")
    def mark_stopped(self,client,job,worker,lease,proof):
        if proof({"job":job,"worker":worker,"lease":lease,"session_generation":self.generation}) is not True:
            raise ValueError("local stop unconfirmed")
        if self.request("stopped",client,job,worker,lease) is not True:
            raise ValueError("central stop unconfirmed")
