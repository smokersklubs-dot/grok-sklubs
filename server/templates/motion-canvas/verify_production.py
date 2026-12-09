"""Mandatory actual staged production worker + native export qualification."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[1]
source=json.loads(Path(sys.argv[1]).read_text())
out=Path(sys.argv[2]).resolve()
out.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(root/"moneyprinter"))
from render import prepare_motion_frames,render
def rgba(file, frame=0):
    return subprocess.check_output(["ffmpeg","-v","error","-i",str(file),"-vf",f"select=eq(n\\,{frame})","-frames:v","1","-f","rawvideo","-pix_fmt","rgba","-"])
def pix(data,w,x,y):
    i=(y*w+x)*4
    return tuple(data[i:i+4])
def red(p):
    return p[0]>220 and p[1]<40 and p[2]<40
# Stage the actual server-generated bundle. Test transparent frames at HD and UHD.
for w,h,fps in [(1920,1080,30),(3840,2160,24)]:
    with tempfile.TemporaryDirectory() as d:
        folder=prepare_motion_frames(source,Path(d),w,h,fps,1)
        assert folder is not None, "Production worker did not run"
        start=rgba(folder/"000000.png")
        end=rgba(folder/f"{fps-2:06}.png")
        assert red(pix(start,w,w//4,h//2)) and pix(start,w,3*w//4,h//2)[3]==0
        assert red(pix(end,w,3*w//4,h//2)) and pix(end,w,w//4,h//2)[3]==0
        import shutil
        shutil.copyfile(folder/"000000.png",out/f"{w}x{h}-start.png")
        shutil.copyfile(folder/f"{fps-2:06}.png",out/f"{w}x{h}-end.png")
# Missing runtime must select native, not emit incomplete output.
deps=os.environ["SKLUBOT_MOTION_DEPS"]
try:
    os.environ["SKLUBOT_MOTION_DEPS"]="/nonexistent/cs03-runtime"
    with tempfile.TemporaryDirectory() as d:
        assert prepare_motion_frames(source,Path(d),1920,1080,30,1) is None
finally:
    os.environ["SKLUBOT_MOTION_DEPS"]=deps
print("Actual staged 1080p/UHD worker frames, alpha and missing-runtime fallback verified")
