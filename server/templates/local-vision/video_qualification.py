"""Offline qualification only. Trusted local operator, private directory, no native job admission.
Constant-rate short clips only; no audio export or production enablement.
"""
import argparse, fcntl, hashlib, json, os, subprocess
from pathlib import Path
from frame_checkpoint import FrameCheckpoint
from semantic_vision import session, SR_SHA, rgba, upscale_frame

def run(source,root,model):
    source,root,model=map(Path,(source,root,model))
    if source.is_symlink() or not source.is_file() or source.stat().st_size>32_000_000: raise ValueError("SOURCE_LIMIT")
    if root.is_symlink() or not root.is_dir() or root.stat().st_mode&0o077: raise ValueError("PRIVATE_DIRECTORY")
    fd=os.open(root/"video.lock",os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        identity=hashlib.sha256(source.read_bytes()+SR_SHA.encode()+b"video-qual-v1:4fps:8frames").hexdigest()
        cache=FrameCheckpoint(root,identity,8)
        engine=None
        reused=0
        for i in range(8):
            if cache.read(i) is not None:
                reused+=1
                continue
            # Explicit sampling, not preservation of original presentation timestamps.
            raw=subprocess.run(["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-ss",str(i/4),"-i",str(source.resolve()),"-map","0:v:0","-frames:v","1","-vf","scale=256:256:force_original_aspect_ratio=decrease","-f","image2pipe","-vcodec","png","pipe:1"],check=True,stdout=subprocess.PIPE,timeout=20).stdout
            if not raw or len(raw)>1_000_000: raise ValueError("FRAME_INPUT_LIMIT")
            im=rgba(raw,256)
            if engine is None: engine=session(model,SR_SHA,5_000_000)
            cache.save(i,upscale_frame(im,engine))
        return {"frames":8,"reused":reused,"sample_fps":4,"audio_preserved":False,"qualification_only":True}
    finally: os.close(fd)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("source");p.add_argument("private_directory");p.add_argument("model")
    a=p.parse_args()
    print(json.dumps(run(a.source,a.private_directory,a.model)))
