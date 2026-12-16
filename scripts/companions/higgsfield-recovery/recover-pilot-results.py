#!/usr/bin/env python3
"""Recover the 18 completed paid pilot results without any new generation.
Requires Python 3 and Pillow. Never writes into production or replaces existing files.
"""
import argparse, hashlib, io, json, urllib.request, re
from pathlib import Path
from PIL import Image

def sha(b):
    return hashlib.sha256(b).hexdigest()

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--receipt",type=Path,default=Path(__file__).with_name("pilot-generation-receipt.json"))
    p.add_argument("--destination",type=Path,required=True)
    a=p.parse_args()
    root=a.destination.resolve()
    root.mkdir(mode=0o700,parents=True,exist_ok=False)
    for sub in ("original","96","256"):
        (root/sub).mkdir()
    receipt=json.loads(a.receipt.read_text())
    assert len(receipt["jobs"])==18 and receipt["actualSpentCredits"]==18
    seen=set()
    rows=[]
    for j in receipt["jobs"]:
        key=j["variant"]+"-"+j["mood"]
        assert re.fullmatch(r"[a-z-]+-[a-z_]+",key) and key not in seen
        seen.add(key)
        q=j["qualification"]
        assert j["status"]=="completed" and q["technicalPass"]
        url=j["resultUrl"]
        assert url.startswith("https://d8j0ntlcm91z4.cloudfront.net/") and url.endswith(".gif")
        with urllib.request.urlopen(url,timeout=60) as response:
            assert response.geturl().startswith("https://d8j0ntlcm91z4.cloudfront.net/")
            b=response.read(25*1024*1024+1)
        assert len(b)==q["sourceBytes"] and sha(b)==q["sourceSHA256"]
        (root/"original"/(key+".gif")).write_bytes(b)
        im=Image.open(io.BytesIO(b))
        assert im.format=="GIF" and im.size==(512,512) and im.n_frames==16
        frames=[];dur=[]
        for i in range(im.n_frames):
            im.seek(i);dur.append(im.info.get("duration",0));frames.append(im.convert("RGBA"))
        assert dur==[q["frameDurationMs"]]*16 and len({sha(f.tobytes()) for f in frames})==16
        assert any(f.getchannel("A").getextrema()[0]<255 for f in frames)
        assert any(f.getchannel("A").getextrema()[1]>0 for f in frames)
        outputs={}
        for px in (96,256):
            out=root/str(px)/(key+".webp")
            f=[v.resize((px,px),Image.Resampling.LANCZOS) for v in frames]
            f[0].save(out,format="WEBP",save_all=True,append_images=f[1:],duration=dur,loop=0,quality=90,method=4)
            w=Image.open(out);wd=[]
            for i in range(w.n_frames):
                w.seek(i);w.load();wd.append(w.info.get("duration"))
            assert w.size==(px,px) and w.n_frames==16 and wd==dur
            actual=sha(out.read_bytes())
            outputs[str(px)]={"sha256":actual,"matchesQualifiedEncoder":actual==q["outputs"][str(px)]["sha256"]}
        rows.append({"variant":j["variant"],"mood":j["mood"],"sourceSHA256":sha(b),"outputs":outputs})
    (root/"recovery-report.json").write_text(json.dumps(rows,indent=2))
    print("18 original GIFs and 36 WebP candidates recovered; artistic approval remains separate.")
if __name__=="__main__":
    main()
