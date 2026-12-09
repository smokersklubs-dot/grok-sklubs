"""Real pinned-model integration check, synthetic inputs only; no accuracy benchmark."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from PIL import Image,ImageDraw

model=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]).resolve()
out.mkdir(parents=True,exist_ok=True)
worker=Path(__file__).with_name("u2netp.py")
image=Image.new("RGBA",(320,240),(238,238,238,255))
d=ImageDraw.Draw(image)
d.ellipse((70,32,250,208), fill=(31,62,132,255))
d.rectangle((127,62,193,172),fill=(234,187,45,255))
d.rectangle((0,0,20,20),fill=(0,0,0,0))
buf=io.BytesIO()
image.save(buf,format="PNG")
data=base64.b64encode(buf.getvalue())
(out/"input.png").write_bytes(buf.getvalue())
def run(path):
    return subprocess.run([sys.executable,"-I","-B",str(worker)],input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=dict(os.environ,SKLUBOT_VISION_U2NETP=str(path)),timeout=90)
start=time.monotonic()
r=run(model)
assert r.returncode==0,r.stderr.decode(errors="replace")
elapsed=time.monotonic()-start
(out/"cutout.png").write_bytes(r.stdout)
with Image.open(io.BytesIO(r.stdout)) as result:
    assert result.format=="PNG" and result.mode=="RGBA" and result.size==image.size
    assert result.getchannel("A").getextrema()[0]==0
    assert result.getchannel("A").getextrema()[1]>100
    assert result.getpixel((5,5))[3]==0
    assert result.convert("RGB").tobytes()==image.convert("RGB").tobytes()
    alpha=result.getchannel("A")
    values=alpha.histogram()
    assert sum(values[:32])>0 and sum(values[128:])>0
bad=out/"corrupted.onnx"
raw=bytearray(model.read_bytes())
raw[-1]^=1
bad.write_bytes(raw)
try:
    denied=run(bad)
    assert denied.returncode!=0 and not denied.stdout and b"LOCAL_VISION_MODEL_INTEGRITY" in denied.stderr
finally:
    bad.unlink()
missing=run(out/"missing.onnx")
assert missing.returncode!=0 and not missing.stdout and b"LOCAL_VISION_MODEL_UNAVAILABLE" in missing.stderr
report={"model":"u2netp","sha256":hashlib.sha256(model.read_bytes()).hexdigest(),"size":model.stat().st_size,"cpu_seconds":round(elapsed,3),"output":"RGBA PNG","fixture":"synthetic geometry","integrity_rejection":True,"missing_rejection":True,"note":"Runtime/alpha qualification only, no commercial weight clearance or accuracy benchmark."}
(out/"report.json").write_text(json.dumps(report,indent=2))
print(json.dumps(report))
