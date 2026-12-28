"""Run from repo root. Derived data goes outside the repository."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageSequence

base = Path("web/public/companions")
catalog = {}
for p in sorted((base/"256").glob("*.webp")):
    shape, color = p.stem.split("-", 1)
    catalog[p.stem] = dict(shape=shape, color=color, clips={})

def measure(frame):
    rgba = np.asarray(frame.convert("RGBA"))
    y,x = np.where(rgba[:,:,3] > 100)
    if not len(x):
        return None
    cx,cy = float(x.mean()),float(y.mean())
    w,h = int(np.ptp(x))+1,int(np.ptp(y))+1
    pose = dict(center=[round(cx,2),round(cy,2)],size=[w,h])
    if name == "boule-violet":
        dark = (rgba[:,:,:3].max(axis=2)<55) & (rgba[:,:,3]>150)
        for key,dx,dy,rx,ry in [('blinkL',-31,-23,18,18),('blinkR',31,-23,18,18),('jawOpen',0,3,24,14)]:
            i,j = round(cx+dx*scale),round(cy+dy*scale)
            a,b = round(rx*scale),round(ry*scale)
            patch = dark[max(0,j-b):j+b,max(0,i-a):i+a]
            pose[key] = int(patch.sum())
    return pose

for p in sorted((base/"anim").glob("*/*.webp")):
    name,mood = p.stem.rsplit("-",1)
    if name not in catalog:
        raise ValueError(p)
    frames = []
    t = 0
    with Image.open(p) as im:
        scale = im.width/256
        for f in ImageSequence.Iterator(im):
            f.load()
            duration = f.info["duration"]
            frames.append(dict(ms=t,duration=duration,pose=measure(f)))
            t += duration
    catalog[name]["clips"].setdefault(mood,{})[p.parent.name] = dict(total=t,frames=frames)
Path(sys.argv[1]).write_text(json.dumps(catalog),encoding="utf8")
for k,v in catalog.items():
    if v["clips"]:
        print(k,len(v["clips"]),sum(len(c["frames"]) for m in v["clips"].values() for c in m.values()))
