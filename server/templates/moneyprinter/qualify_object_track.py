"""Qualify explicit object tracking on decoded synthetic video, including occlusion."""
import sys,tempfile,subprocess
from pathlib import Path
import numpy as np
from reframe import WIDTH,FPS,decode,report_object
height=96;length=2
rng=np.random.default_rng(42)
texture=rng.integers(30,240,(24,24,3),dtype=np.uint8)
frames=np.full((12,height,WIDTH,3),15,dtype=np.uint8)
for i in range(12):
    if i==6:continue
    x,y=25+i*4,25+i
    frames[i,y:y+24,x:x+24]=texture
roi={"x":25/WIDTH,"y":25/height,"w":24/WIDTH,"h":24/height}
with tempfile.TemporaryDirectory() as td:
    path=Path(td)/"test.mp4"
    subprocess.run(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{WIDTH}x{height}","-r",str(FPS),"-i","pipe:0","-c:v","libx264","-crf","10","-pix_fmt","yuv420p",str(path)],input=frames.tobytes(),check=True)
    decoded,h=decode(str(path),0,length)
    report=report_object(decoded,h,0,roi)
    seen=report["seen"]
    assert len(seen)==12,seen
    assert seen[6][1:]==[-1,-1],seen
    for i,(_,x,y) in enumerate(seen):
        if i==6:continue
        assert abs(x-(25+i*4+12)/WIDTH)<.04 and abs(y-(25+i+12)/height)<.05,(i,seen)
print("Actual FFmpeg decoding and local appearance tracking verified, including lost-frame reporting.")

# Exercise the new bounded matcher on textured, translated frames and a lost frame.
from reframe import report_similarity
similar=report_similarity(frames.astype(np.float32),height,0,roi)["transforms"]
assert len(similar)==12 and similar[6][1:]==[-1,-1,0,0],similar
assert abs(similar[1][1]-(25+4+12)/WIDTH)<.04,similar
assert abs(similar[1][3]-1)<=.1 and abs(similar[1][4])<=10,similar
