"""Find where the main subject is in a passage of a verified bot video (F4, follow the subject when reframing).

No face-detection model ships with the bot desktop that is both permissive and usable commercially for code AND weights,
so this is a model-free estimate built only on FFmpeg and NumPy (BSD): skin-tone areas (YCbCr range), weighted
towards the upper part of the picture and towards areas that move (a speaking face moves), followed from frame to
frame so the same person is kept. When no skin area is seen, the moving area is used (people in motion); when nothing
moves either, the frame reports nobody (x = -1) and the studio keeps the shot's fixed focus point.
Output: {"aspect": width / height of the rush, "fps": analysis frames per second, "seen": [[t, x, y], ...]} with t in
seconds of the rush and x, y from 0 to 1. With "two": true (the split view, two stacked crops), the two main skin areas
at least a fifth of the picture apart are followed instead, each kept on the same person from frame to frame:
"seen" is the person on the left at the start, "second" the other one.
"""

import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"

import numpy as np

FPS = 6
WIDTH = 160


def open_media(bot, folder, filename):
    if (not re.fullmatch(r"[a-zA-Z0-9_-]+", bot) or folder != "uploads"
            or not re.fullmatch(r"[^/\\\x00-\x1f]{1,180}\.(?i:mp4|mov|webm)", filename)):
        raise ValueError("Invalid media")
    shared = Path("/root/libraries") / bot
    root = shared if shared.is_dir() else Path("/root/files")
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    root_fd = os.open(root, flags)
    try:
        folder_fd = os.open(folder, flags, dir_fd=root_fd)
        try:
            media_fd = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder_fd)
        finally:
            os.close(folder_fd)
    finally:
        os.close(root_fd)
    if not stat.S_ISREG(os.fstat(media_fd).st_mode):
        os.close(media_fd)
        raise ValueError("Invalid media")
    return media_fd


def decode(path_or_fd, start, length):
    """Small RGB frames of the passage, FPS per second, WIDTH pixels wide (FFmpeg turns the picture upright)."""
    source = f"/proc/self/fd/{path_or_fd}" if isinstance(path_or_fd, int) else path_or_fd
    pass_fds = (path_or_fd,) if isinstance(path_or_fd, int) else ()
    probe = subprocess.check_output(
        ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-protocol_whitelist", "file",
         "-format_whitelist", "mov,matroska,webm", "-ss", str(start), "-i", source, "-map", "0:v:0", "-an",
         "-frames:v", "1", "-vf", f"scale={WIDTH}:-2", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
        pass_fds=pass_fds, timeout=35)
    height = len(probe) // WIDTH
    if height < 8 or height > 480:
        raise ValueError("No picture")
    raw = subprocess.check_output(
        ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-protocol_whitelist", "file",
         "-format_whitelist", "mov,matroska,webm", "-ss", str(start), "-i", source, "-map", "0:v:0", "-an",
         "-t", str(length), "-vf", f"fps={FPS},scale={WIDTH}:{height}", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
        pass_fds=pass_fds, timeout=100)
    frames = np.frombuffer(raw, dtype=np.uint8)
    count = len(frames) // (WIDTH * height * 3)
    return frames[:count * WIDTH * height * 3].reshape(count, height, WIDTH, 3).astype(np.float32), height


def smooth(values, size):
    kernel = np.ones(size, dtype=np.float32) / size
    return np.convolve(values, kernel, mode="same")


def subjects(frames, height):
    """[x, y] of the main subject per frame (or None)."""
    band = max(3, int(WIDTH * 0.08)) | 1
    rows = np.where(np.arange(height) < height * 0.75, 1.0, 0.4).astype(np.float32)[:, None]
    out, previous, before = [], None, None
    for frame in frames:
        r, g, b = frame[..., 0], frame[..., 1], frame[..., 2]
        y = 0.299 * r + 0.587 * g + 0.114 * b
        cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
        cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
        skin = ((cb >= 77) & (cb <= 127) & (cr >= 133) & (cr <= 173) & (y > 40)).astype(np.float32)
        moving = (np.abs(y - before) > 14).astype(np.float32) if before is not None else np.zeros_like(y)
        before = y
        column = smooth((skin * rows).sum(0) * (1 + 1.5 * (skin * moving).sum(0) / np.maximum(1, skin.sum(0))), band)
        best = float(column.max())
        if best >= 0.02 * height:
            peaks = [i for i in range(WIDTH) if column[i] >= 0.35 * best
                     and column[i] >= column[max(0, i - 1)] and column[i] >= column[min(WIDTH - 1, i + 1)]]
            pick = int(np.argmax(column))
            if previous is not None:
                near = [i for i in peaks if abs(i - previous[0] * WIDTH) <= 0.12 * WIDTH and column[i] >= 0.5 * best]
                if near:
                    pick = min(near, key=lambda i: abs(i - previous[0] * WIDTH))
            lo, hi = max(0, pick - band), min(WIDTH, pick + band + 1)
            profile = skin[:, lo:hi].sum(1)
            filled = np.nonzero(profile >= 0.3 * profile.max())[0]
            top = int(filled[0])
            depth = min(int(filled[-1]) - top + 1, int((hi - lo) * 1.3))
            spot = [(pick + 0.5) / WIDTH, (top + depth / 2) / height]
        elif moving.mean() > 0.01:
            xs, ys = moving.sum(0), moving.sum(1)
            spot = [float((xs * (np.arange(WIDTH) + 0.5)).sum() / xs.sum()) / WIDTH,
                    0.8 * float((ys * (np.arange(height) + 0.5)).sum() / ys.sum()) / height]
        else:
            spot = None
        out.append(spot)
        if spot is not None:
            previous = spot
    return out


def candidates(frames, height):
    """Per frame, up to two skin areas at least a fifth of the width apart: [[x, y], ...] (the strongest first)."""
    band = max(3, int(WIDTH * 0.08)) | 1
    rows = np.where(np.arange(height) < height * 0.75, 1.0, 0.4).astype(np.float32)[:, None]
    out = []
    for frame in frames:
        r, g, b = frame[..., 0], frame[..., 1], frame[..., 2]
        y = 0.299 * r + 0.587 * g + 0.114 * b
        cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
        cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
        skin = ((cb >= 77) & (cb <= 127) & (cr >= 133) & (cr <= 173) & (y > 40)).astype(np.float32)
        column = smooth((skin * rows).sum(0), band)
        best = float(column.max())
        spots = []
        if best >= 0.02 * height:
            order = np.argsort(-column)
            for i in order:
                if column[i] < 0.35 * best or len(spots) == 2:
                    break
                if all(abs(i - s) >= 0.2 * WIDTH for s, _ in spots):
                    lo, hi = max(0, i - band), min(WIDTH, i + band + 1)
                    profile = skin[:, lo:hi].sum(1)
                    filled = np.nonzero(profile >= 0.3 * profile.max())[0]
                    top = int(filled[0])
                    depth = min(int(filled[-1]) - top + 1, int((hi - lo) * 1.3))
                    spots.append((int(i), [(i + 0.5) / WIDTH, (top + depth / 2) / height]))
        out.append([spot for _, spot in spots])
    return out


def two_subjects(frames, height):
    """Two people followed separately: each frame's areas go to the slot whose last position is nearest."""
    first, second, a, b = [], [], None, None
    for spots in candidates(frames, height):
        sa = sb = None
        if len(spots) == 2:
            p, q = spots
            if a is None and b is None:
                sa, sb = (p, q) if p[0] <= q[0] else (q, p)
            else:
                ra, rb = a or b, b or a
                keep = abs(p[0] - ra[0]) + abs(q[0] - rb[0]) <= abs(q[0] - ra[0]) + abs(p[0] - rb[0])
                sa, sb = (p, q) if keep else (q, p)
        elif len(spots) == 1:
            p = spots[0]
            if b is not None and (a is None or abs(p[0] - b[0]) < abs(p[0] - a[0])):
                sb = p
            else:
                sa = p
        first.append(sa)
        second.append(sb)
        a, b = sa or a, sb or b
    return first, second


def object_spots(frames, roi):
    """Fixed-size appearance matching within a bounded local search. No identity or semantic detection."""
    if len(frames)==0 or not isinstance(roi,dict) or set(roi)!={"x","y","w","h"}:
        raise ValueError("Invalid tracking region")
    vals=[roi[k] for k in ("x","y","w","h")]
    if any(type(v) not in (int,float) or not math.isfinite(v) for v in vals):
        raise ValueError("Invalid tracking region")
    rx,ry,rw,rh=vals
    if not (0<=rx<1 and 0<=ry<1 and .04<=rw<=.65 and .04<=rh<=.65 and rx+rw<=1.000001 and ry+rh<=1.000001):
        raise ValueError("Invalid tracking region")
    height,width=frames.shape[1:3]
    pw,ph=max(4,round(rw*width)),max(4,round(rh*height))
    x,y=min(width-pw,round(rx*width)),min(height-ph,round(ry*height))
    xs=np.linspace(0,pw-1,min(12,pw)).round().astype(int)
    ys=np.linspace(0,ph-1,min(12,ph)).round().astype(int)
    def patch(frame,a,b):
        return frame[b+ys[:,None],a+xs[None,:],:].astype(np.float32)
    original=patch(frames[0],x,y)
    # A featureless region has no reliable appearance signature.
    if float(original.std(axis=(0,1)).mean())<4: raise ValueError("Tracking region needs visible texture")
    result=[[(x+pw/2)/width,(y+ph/2)/height]]
    rad_x=max(3,round(width*.12));rad_y=max(3,min(32,round(height*.12)))
    for frame in frames[1:]:
        def candidates(step,cx,cy,dx,dy):
            x0,x1=max(0,cx-dx),min(width-pw,cx+dx)
            y0,y1=max(0,cy-dy),min(height-ph,cy+dy)
            for b in sorted(set(range(y0,y1+1,step))|{y1}):
                for a in sorted(set(range(x0,x1+1,step))|{x1}):
                    score=float(np.abs(patch(frame,a,b)-original).mean()/255)
                    yield score,a,b
        matches=sorted(candidates(1,x,y,rad_x,rad_y))
        score,nx,ny=matches[0]
        distant=[s for s,a,b in matches if abs(a-nx)>pw*.6 or abs(b-ny)>ph*.6]
        if score>.20 or (distant and min(distant)-score<.018):
            result.append(None)
            continue
        x,y=nx,ny
        result.append([(x+pw/2)/width,(y+ph/2)/height])
    return result


def report_object(frames,height,start,roi):
    seen=[[round(start+i/FPS,3),-1,-1] if spot is None else [round(start+i/FPS,3),round(spot[0],3),round(spot[1],3)] for i,spot in enumerate(object_spots(frames,roi))]
    return {"aspect":round(WIDTH/height,4),"fps":FPS,"seen":seen}



def similarity_spots(frames, roi):
    """Bounded local similarity search; angle in clockwise image degrees, uniform pixel scale.
    No identity/reidentification. Fixed original template; fail closed on ambiguous matches.
    """
    if len(frames)<2 or len(frames)>60:
        raise ValueError("Similarity tracking supports up to 10 seconds")
    if not isinstance(roi,dict) or set(roi)!={"x","y","w","h"}:
        raise ValueError("Invalid tracking region")
    rx,ry,rw,rh=(roi[k] for k in ("x","y","w","h"))
    if any(type(v) not in (int,float) or not math.isfinite(v) for v in (rx,ry,rw,rh)) or not (0<=rx<1 and 0<=ry<1 and .04<=rw<=.65 and .04<=rh<=.65 and rx+rw<=1.000001 and ry+rh<=1.000001):
        raise ValueError("Invalid tracking region")
    height,width=frames.shape[1:3]
    pw,ph=round(rw*width),round(rh*height)
    if min(pw,ph)<12: raise ValueError("Similarity tracking needs at least 12 analysis pixels per axis")
    x0,y0=min(width-pw,round(rx*width)),min(height-ph,round(ry*height))
    cx,cy=x0+(pw-1)/2,y0+(ph-1)/2
    gx,gy=np.meshgrid(np.linspace(-(pw-1)/2,(pw-1)/2,12),np.linspace(-(ph-1)/2,(ph-1)/2,12))
    gx,gy=gx.ravel(),gy.ravel()
    original=frames[0,np.rint(cy+gy).astype(int),np.rint(cx+gx).astype(int),:]
    if float(original.std(axis=0).mean())<8: raise ValueError("Tracking region needs visible texture")
    result=[[(cx+.5)/width,(cy+.5)/height,1.,0.]]
    scale,angle=1.,0.
    # Bound work: at most 60 frames; 5 x 5 transforms, 9 x 9 local centers, plus a small refinement.
    for frame in frames[1:]:
        def search(center_x,center_y,scales,angles,offsets):
            dx,dy=np.meshgrid(offsets,offsets)
            xx=center_x+dx.ravel(); yy=center_y+dy.ravel()
            matches=[]
            for s in scales:
                if not .65<=s<=1.6: continue
                for a in angles:
                    if not -75<=a<=75: continue
                    rad=math.radians(a)
                    u=s*(math.cos(rad)*gx-math.sin(rad)*gy)
                    v=s*(math.sin(rad)*gx+math.cos(rad)*gy)
                    xs=np.rint(xx[:,None]+u).astype(int);ys=np.rint(yy[:,None]+v).astype(int)
                    valid=(xs.min(1)>=0)&(xs.max(1)<width)&(ys.min(1)>=0)&(ys.max(1)<height)
                    ids=np.flatnonzero(valid)
                    if len(ids)==0: continue
                    samples=frame[ys[ids],xs[ids],:]
                    scores=np.abs(samples-original).mean(axis=(1,2))/255
                    for i,score in zip(ids,scores):
                        matches.append((float(score),float(xx[i]),float(yy[i]),float(s),float(a)))
            return sorted(matches)
        coarse=search(cx,cy,[round(scale+d,3) for d in (-.2,-.1,0,.1,.2)],[angle+d for d in (-20,-10,0,10,20)],np.arange(-12,13,3))
        if not coarse: result.append(None);continue
        _,nx,ny,ns,na=coarse[0]
        fine=search(nx,ny,[round(ns+d,3) for d in (-.05,0,.05)],[na+d for d in (-5,0,5)],np.arange(-2,3))
        if not fine: result.append(None);continue
        score,nx,ny,ns,na=fine[0]
        # Ambiguity at a substantially different pose/location, including alternative coarse candidates.
        alternatives=[m[0] for m in coarse+fine if abs(m[1]-nx)>pw*.35 or abs(m[2]-ny)>ph*.35 or abs(m[3]-ns)>.14 or abs(m[4]-na)>15]
        if score>.17 or (alternatives and min(alternatives)-score<.018):
            result.append(None);continue
        cx,cy,scale,angle=nx,ny,ns,na
        result.append([(cx+.5)/width,(cy+.5)/height,scale,angle])
    return result

def report_similarity(frames,height,start,roi):
    samples=similarity_spots(frames,roi)
    transforms=[[round(start+i/FPS,3),-1,-1,0,0] if p is None else [round(start+i/FPS,3),*[round(v,5) for v in p]] for i,p in enumerate(samples)]
    return {"aspect":round(WIDTH/height,4),"fps":FPS,"seen":[r[:3] for r in transforms],"transforms":transforms}


def analyze(request):
    start, length = float(request["start"]), float(request["length"])
    if not math.isfinite(start) or not math.isfinite(length) or not 0 <= start < 86400 or not 0.5 <= length <= 60:
        raise ValueError("Invalid interval")
    fd = open_media(request["bot"], request["folder"], request["filename"])
    try:
        frames, height = decode(fd, start, length)
    finally:
        os.close(fd)
    if request.get("roi") is not None:
        if request.get("two") is True: raise ValueError("Object tracking and split view are mutually exclusive")
        if request.get("similarity") is True:
            return report_similarity(frames,height,start,request["roi"])
        return report_object(frames,height,start,request["roi"])
    return report_two(frames, height, start) if request.get("two") is True else report(frames, height, start)


def report(frames, height, start):
    seen = []
    for i, spot in enumerate(subjects(frames, height)):
        t = round(start + i / FPS, 3)
        seen.append([t, -1, -1] if spot is None else [t, round(min(1, max(0, spot[0])), 3), round(min(1, max(0, spot[1])), 3)])
    return {"aspect": round(WIDTH / height, 4), "fps": FPS, "seen": seen}


def report_two(frames, height, start):
    def rows(spots):
        return [[round(start + i / FPS, 3), -1, -1] if s is None else
                [round(start + i / FPS, 3), round(min(1, max(0, s[0])), 3), round(min(1, max(0, s[1])), 3)] for i, s in enumerate(spots)]
    first, second = two_subjects(frames, height)
    return {"aspect": round(WIDTH / height, 4), "fps": FPS, "seen": rows(first), "second": rows(second)}


if __name__ == "__main__":
    print(json.dumps(analyze(json.load(sys.stdin)), allow_nan=False))
