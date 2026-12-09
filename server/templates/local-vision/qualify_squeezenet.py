"""Actual local CPU model qualification; synthetic fixture, no customer media."""
import io,json,sys,time,tempfile
from pathlib import Path
from PIL import Image,ImageDraw
from squeezenet import classify
model,labels,out=map(Path,sys.argv[1:4])
out.mkdir(parents=True,exist_ok=True)
im=Image.new("RGBA",(320,240),"white")
draw=ImageDraw.Draw(im);draw.ellipse((70,40,250,220),fill="#f3a30e",outline="#d47000",width=5)
buf=io.BytesIO();im.save(buf,format="PNG");raw=buf.getvalue()
start=time.monotonic();result=classify(raw,model,labels);elapsed=time.monotonic()-start
second=classify(raw,model,labels)
assert result==second,"CPU predictions should repeat"
scores=[x["score"] for x in result["candidates"]]
assert len(scores)==5 and all(0<=x<=1 for x in scores) and scores==sorted(scores,reverse=True)
assert len({x["index"] for x in result["candidates"]})==5
assert all(x["label"] for x in result["candidates"])
with tempfile.TemporaryDirectory() as td:
    corrupt=Path(td)/"corrupt.onnx";data=bytearray(model.read_bytes());data[-1]^=1;corrupt.write_bytes(data)
    try: classify(raw,corrupt,labels)
    except ValueError as exc: assert "INTEGRITY" in str(exc)
    else: raise AssertionError("Corrupt model accepted")
    wrong=Path(td)/"labels.txt";wrong.write_bytes(labels.read_bytes()+b"x")
    try: classify(raw,model,wrong)
    except ValueError as exc: assert "INTEGRITY" in str(exc)
    else: raise AssertionError("Corrupt labels accepted")
(out/"synthetic.png").write_bytes(raw)
(out/"report.json").write_text(json.dumps({**result,"wall_seconds":elapsed,"note":"Runtime verification only; synthetic image is not an accuracy benchmark."},indent=2))
print("Verified real SqueezeNet CPU inference, five ranked candidates, deterministic repeat and corrupt model/label rejection")
