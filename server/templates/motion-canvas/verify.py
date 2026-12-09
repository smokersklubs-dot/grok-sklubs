"""Decode actual PNGs to prove frame count, alpha, and motion timing."""
import json
import pathlib
import subprocess
import sys
root = pathlib.Path(sys.argv[1])
meta = json.loads((root / "manifest.json").read_text())
assert meta == {"engine":"motion-canvas/3.17.2","width":320,"height":180,"fps":30,"frames":60,"duration":2}, meta
assert len(list(root.glob("*.png"))) == 60
def pixels(frame):
    data = subprocess.check_output(["ffmpeg","-v","error","-i",str(root / f"{frame:06}.png"),"-f","rawvideo","-pix_fmt","rgba","-"])
    assert len(data) == 320*180*4
    return lambda x,y: tuple(data[(y*320+x)*4:(y*320+x)*4+4])
first,mid,last = pixels(0),pixels(15),pixels(45)
assert first(80,90)==(255,0,0,255), first(80,90)
assert mid(160,90)==(255,0,0,255), mid(160,90)
assert last(240,90)==(255,0,0,255), last(240,90)
assert first(240,90)[3]==last(80,90)[3]==mid(5,5)[3]==0
print("Verified 60 frames, motion timing, 320x180 dimensions and transparent background")
