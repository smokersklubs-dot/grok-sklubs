"""Run actual pinned CPU inference on a generated still; not an accuracy benchmark."""
import io,json,sys,tempfile
from pathlib import Path
from PIL import Image,ImageDraw
from depth_anything import estimate
def main():
    path=Path(sys.argv[1])
    im=Image.new("RGB",(256,192),"skyblue")
    draw=ImageDraw.Draw(im)
    draw.polygon([(0,192),(125,80),(256,192)],fill="gray")
    draw.rectangle((30,70,95,170),fill="red")
    raw=io.BytesIO();im.save(raw,format="PNG")
    a=estimate(raw.getvalue(),path)
    assert a["model"]=="depth-anything-v2-small"
    assert a["grid"] is not None and len(a["grid"])==256
    assert all(0<=v<=1 for v in a["grid"])
    assert max(a["grid"])-min(a["grid"])>.01
    with tempfile.TemporaryDirectory() as d:
        bad=Path(d)/"wrong.onnx";bad.write_bytes(b"corrupt")
        try: estimate(raw.getvalue(),bad)
        except ValueError as e: assert "INTEGRITY" in str(e)
        else: raise AssertionError("Corrupt model accepted")
    out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
    (out/"report.json").write_text(json.dumps(a,indent=2))
    print("Actual pinned CPU depth inference and integrity checks passed")
if __name__=="__main__": main()
