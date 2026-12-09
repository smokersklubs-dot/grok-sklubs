"""Actual local model execution on synthetic data; not a semantic accuracy benchmark."""
import hashlib,io,json,sys,tempfile
from pathlib import Path
from PIL import Image,ImageDraw
from semantic_vision import upscale,detect
mode=sys.argv[1]
im=Image.new("RGBA",(64,48),(50,100,180,255))
d=ImageDraw.Draw(im);d.rectangle((12,8,35,31),fill=(255,0,0,255));d.rectangle((0,0,5,5),fill=(0,0,0,0))
buf=io.BytesIO();im.save(buf,format="PNG");raw=buf.getvalue()
model=Path(sys.argv[2])
if mode=="upscale":
    out=upscale(raw,model)
    with Image.open(io.BytesIO(out)) as result:
        assert result.size==(256,192) and result.mode=="RGBA"
        assert result.getchannel("A").getextrema()==(0,255)
    Path(sys.argv[3]).write_bytes(out)
    with tempfile.TemporaryDirectory() as td:
        bad=Path(td)/"bad.onnx";bad.write_bytes(b"bad")
        try: upscale(raw,bad)
        except ValueError as exc: assert "INTEGRITY" in str(exc)
        else: raise AssertionError("Corrupt model accepted")
else:
    tokenizer=Path(sys.argv[3]);digest=hashlib.sha256(tokenizer.read_bytes()).hexdigest()
    report=detect(raw,["a red square","a blue background"],model,tokenizer,digest)
    assert report["model"]=="owlvit-base-patch32-int8" and len(report["detections"])<=20
    assert all(0<=v["query"]<2 and 0<=v["score"]<=1 and all(0<=x<=1 for x in v["box"]) for v in report["detections"])
    Path(sys.argv[4]).write_text(json.dumps({"tokenizer_sha256":digest,"report":report},indent=2))
    try: detect(raw,["red square"],model,tokenizer,"0"*64)
    except ValueError as exc: assert "INTEGRITY" in str(exc)
    else: raise AssertionError("Wrong tokenizer digest accepted")
print("Local model execution and integrity refusal passed:",mode)
