"""Offline qualification only. Trusted local operator, private directory, no native job admission.
Short sampled preview or bounded verified source-rate CFR qualification; no production enablement.
"""
import argparse, fcntl, hashlib, json, os, subprocess, tempfile
from pathlib import Path
from fractions import Fraction
from frame_checkpoint import FrameCheckpoint
from preview_mux import encode_preview, probe
from video_timing import source_cfr, frame_times
from semantic_vision import session, SR_SHA, rgba, upscale_frame, verified

def run(source,root,model,*,preserve_cfr=False):
    source,root,model=map(Path,(source,root,model))
    if source.is_symlink() or not source.is_file() or source.stat().st_size>32_000_000: raise ValueError("SOURCE_LIMIT")
    if root.is_symlink() or not root.is_dir() or root.stat().st_mode&0o077: raise ValueError("PRIVATE_DIRECTORY")
    fd=os.open(root/"video.lock",os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        # Check the model even when all frames can be reused without inference.
        verified(model,SR_SHA,5_000_000)
        rate,count=Fraction(4),8
        if preserve_cfr:
            streams=[s for s in probe(source)["streams"] if s.get("codec_type")=="video"]
            if len(streams)!=1: raise ValueError("CFR_VIDEO_STREAM")
            rate,count=source_cfr(source,streams[0])
        source_bytes=source.read_bytes()
        source_digest=hashlib.sha256(source_bytes).digest()
        # Separate cache identity for source-rate mode; never reuse sampled 4fps frames.
        identity=hashlib.sha256(source_bytes+SR_SHA.encode()+b"video-qual-v1:4fps:8frames").hexdigest() if not preserve_cfr else hashlib.sha256(source_digest+SR_SHA.encode()+f"video-cfr-v1:{rate}:{count}".encode()).hexdigest()
        cache=FrameCheckpoint(root,identity,count)
        engine=None
        reused=0
        with tempfile.TemporaryDirectory(prefix=".source-frames-",dir=root) as staging:
            staging=Path(staging)
            if preserve_cfr and any(cache.read(i) is None for i in range(count)):
                subprocess.run(["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",str(source.resolve()),"-map","0:v:0","-vf","scale=256:256:force_original_aspect_ratio=decrease","-fps_mode","passthrough","-frames:v",str(count+1),"-threads","1","-start_number","0",str(staging/"frame-%06d.png")],check=True,timeout=60)
                if len(list(staging.glob("frame-*.png")))!=count: raise ValueError("CFR_DECODE_COUNT")
            for i in range(count):
                if cache.read(i) is not None:
                    reused+=1
                    continue
                if preserve_cfr:
                    with (staging/f"frame-{i:06d}.png").open("rb") as f: raw=f.read(1_000_001)
                else:
                    # Explicit sampling, not preservation of original presentation timestamps.
                    raw=subprocess.run(["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-ss",str(i/4),"-i",str(source.resolve()),"-map","0:v:0","-frames:v","1","-vf","scale=256:256:force_original_aspect_ratio=decrease","-f","image2pipe","-vcodec","png","pipe:1"],check=True,stdout=subprocess.PIPE,timeout=20).stdout
                if not raw or len(raw)>1_000_000: raise ValueError("FRAME_INPUT_LIMIT")
                im=rgba(raw,256)
                if engine is None: engine=session(model,SR_SHA,5_000_000)
                cache.save(i,upscale_frame(im,engine))
        # Revalidate all cached frames before encoding. The private directory is exclusively locked.
        geometry=None
        for i in range(count):
            data=cache.read(i)
            if data is None: raise ValueError("FRAME_INTEGRITY")
            im=rgba(data,1024)
            if geometry is None: geometry=im.size
            if im.size!=geometry or any(v%2 for v in im.size): raise ValueError("FRAME_GEOMETRY")
        fd_out,tmp=tempfile.mkstemp(prefix=".preview-",suffix=".mp4",dir=root)
        os.close(fd_out)
        try:
            evidence=encode_preview(source,root,tmp,geometry,rate=rate,count=count,preserve_cfr=preserve_cfr)
            if preserve_cfr and any(abs(a-b)>Fraction(1,1000) for a,b in zip(frame_times(source),frame_times(tmp))): raise ValueError("CFR_ROUNDTRIP_TIMESTAMPS")
            if hashlib.sha256(source.read_bytes()).digest()!=source_digest: raise ValueError("SOURCE_CHANGED")
            with open(tmp,"rb") as f: os.fsync(f.fileno())
            os.replace(tmp,root/"preview.mp4")
            dfd=os.open(root,os.O_RDONLY|os.O_DIRECTORY)
            try: os.fsync(dfd)
            finally: os.close(dfd)
            return {"frames":count,"reused":reused,"sample_fps":float(rate),"frame_rate":str(rate),"duration_seconds":float(count/rate),
                    **evidence,
                    "original_timestamps_preserved":preserve_cfr,"qualification_only":True}
        finally:
            if os.path.exists(tmp): os.unlink(tmp)
    finally: os.close(fd)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("source");p.add_argument("private_directory");p.add_argument("model")
    p.add_argument("--preserve-cfr",action="store_true")
    a=p.parse_args()
    print(json.dumps(run(a.source,a.private_directory,a.model,preserve_cfr=a.preserve_cfr)))
