"""Actual local model execution on synthetic data; not a semantic accuracy benchmark."""
import hashlib,io,json,sys,tempfile,time
from pathlib import Path
from PIL import Image,ImageDraw
from semantic_vision import upscale,detect
mode=sys.argv[1]
# Optional physical-host qualification only; CPU remains the CI default.
expected=4 if mode=="upscale" else 5
args=sys.argv[expected:]
hd="--hd" in args
if hd:
    if mode!="upscale" or args.count("--hd")!=1: raise ValueError("HD requires upscale qualification")
    args.remove("--hd")
if args and (len(args)!=2 or args[0]!="--cuda-mib"): raise ValueError("Invalid qualification arguments")
budget=int(args[1])*1024**2 if args else None
for invalid in (0,True,5*1024**3):
    from semantic_vision import session
    try: session(Path("unused"),"0"*64,1,qualification_cuda_bytes=invalid)
    except ValueError as exc: assert "GPU_BUDGET" in str(exc)
    else: raise AssertionError("Invalid GPU budget accepted")
started=time.monotonic()
im=Image.new("RGBA",(768,512) if hd else (64,48),(50,100,180,255))
d=ImageDraw.Draw(im);d.rectangle((12,8,35,31),fill=(255,0,0,255));d.rectangle((0,0,5,5),fill=(0,0,0,0))
buf=io.BytesIO();im.save(buf,format="PNG");raw=buf.getvalue()
model=Path(sys.argv[2])
if mode=="upscale":
    if hd:
        try: upscale(raw,model)
        except ValueError as exc: assert "LOCAL_VISION_INPUT" in str(exc)
        else: raise AssertionError("Production accepted HD input")
    out=upscale(raw,model,qualification_cuda_bytes=budget,qualification_hd=hd)
    with Image.open(io.BytesIO(out)) as result:
        assert result.size==(im.width*4,im.height*4) and result.mode=="RGBA"
        assert result.getchannel("A").getextrema()==(0,255)
    Path(sys.argv[3]).write_bytes(out)
    with tempfile.TemporaryDirectory() as td:
        bad=Path(td)/"bad.onnx";bad.write_bytes(b"bad")
        try: upscale(raw,bad,qualification_hd=hd)
        except ValueError as exc: assert "INTEGRITY" in str(exc)
        else: raise AssertionError("Corrupt model accepted")
else:
    tokenizer=Path(sys.argv[3]);digest=hashlib.sha256(tokenizer.read_bytes()).hexdigest()
    report=detect(raw,["a red square","a blue background"],model,tokenizer,digest,qualification_cuda_bytes=budget)
    assert report["model"]=="owlvit-base-patch32-int8" and len(report["detections"])<=20
    assert all(0<=v["query"]<2 and 0<=v["score"]<=1 and all(0<=x<=1 for x in v["box"]) for v in report["detections"])
    Path(sys.argv[4]).write_text(json.dumps({"tokenizer_sha256":digest,"report":report},indent=2))
    try: detect(raw,["red square"],model,tokenizer,"0"*64)
    except ValueError as exc: assert "INTEGRITY" in str(exc)
    else: raise AssertionError("Wrong tokenizer digest accepted")
print(json.dumps({"qualification":mode,"hd":hd,"source_size":im.size,"provider_requested":"CUDA" if budget is not None else "CPU","arena_budget_bytes":budget,"elapsed_seconds":round(time.monotonic()-started,3),"physical_vram_peak_measured":False}))
