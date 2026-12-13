"""Host-side verification for the restricted CM07.4 worker output.
Call only after independently confirming worker stopped and directory is private.
Does not authorize download or validate all semantics of binary formats."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat

MAX_BYTES=64*1024*1024
MAX_FILES=100
def valid_digest(v):
    return isinstance(v,str) and re.fullmatch(r"[a-f0-9]{64}",v) is not None

def verify(root, expected_sha, operation, fmt):
    if not valid_digest(expected_sha) or root.is_symlink() or not root.is_dir():
        raise ValueError("invalid root or input digest")
    if operation not in {"blender-model","blender-render","blender-cloth","blender-animation","godot-export","ffmpeg-video"} or fmt not in {"glb","gltf","obj","fbx"}:
        raise ValueError("invalid operation")
    def regular(p):
        s=p.lstat()
        if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or s.st_size<1:
            raise ValueError("not a regular private file")
        return s
    meta=root/"manifest.json"
    if regular(meta).st_size>65536:raise ValueError("manifest too large")
    m=json.loads(meta.read_bytes())
    if not isinstance(m,dict) or m.get("version")!=1 or m.get("inputSha256")!=expected_sha or m.get("operation")!=operation:
        raise ValueError("manifest mismatch")
    entries=m.get("artifacts")
    if not isinstance(entries,list) or not 1<=len(entries)<=MAX_FILES:raise ValueError("file count")
    seen=set();total=0
    for a in entries:
        if not isinstance(a,dict) or set(a)!={"path","bytes","sha256"}:raise ValueError("entry schema")
        name=a["path"]
        if not isinstance(name,str) or len(name)>200 or not re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*",name) or any(x in (".","..") for x in name.split("/")) or name in seen or name=="manifest.json":raise ValueError("invalid path")
        seen.add(name)
        p=root/name
        for parent in p.parents:
            if parent==root:break
            if parent.is_symlink() or not parent.is_dir():raise ValueError("unsafe parent")
        s=regular(p);total+=s.st_size
        if total>MAX_BYTES or type(a["bytes"]) is not int or a["bytes"]!=s.st_size or not valid_digest(a["sha256"]):raise ValueError("size or digest invalid")
        h=hashlib.sha256()
        with p.open("rb") as f:
            prefix=f.read(16);h.update(prefix)
            for block in iter(lambda:f.read(65536),b""):h.update(block)
        if h.hexdigest()!=a["sha256"]:raise ValueError("digest mismatch")
        if name.endswith(".glb") and prefix[:4]!=b"glTF":raise ValueError("GLB signature")
        if name.endswith(".png") and prefix[:8]!=b"\x89PNG\r\n\x1a\n":raise ValueError("PNG signature")
        if name.endswith(".mp4") and prefix[4:8]!=b"ftyp":raise ValueError("MP4 signature")
        if name.endswith(".blend") and not prefix.startswith((b"BLENDER",b"\x28\xb5\x2f\xfd")):raise ValueError("blend signature")
    actual=set()
    for p in root.rglob("*"):
        if p.is_symlink():raise ValueError("symlink")
        if p.is_dir():continue
        regular(p)
        actual.add(p.relative_to(root).as_posix())
    if actual!=seen|{"manifest.json"}:raise ValueError("unlisted files")
    if operation=="godot-export":
        expected={"game/project.godot","game/main.tscn","game/main.gd"}
        if seen!=expected:raise ValueError("unexpected game files")
    elif operation=="ffmpeg-video":
        if seen!={"preview.mp4"}:raise ValueError("unexpected video files")
    else:
        expected={"scene.blend","model."+fmt}
        if operation!="blender-model":expected.add("preview.png")
        if not expected.issubset(seen):raise ValueError("missing artifacts")
        if any(x not in expected and not (fmt=="gltf" and x=="model.bin") and not (fmt=="obj" and x=="model.mtl") for x in seen):raise ValueError("unexpected model files")
    return {"manifestSha256":hashlib.sha256(meta.read_bytes()).hexdigest(),"files":len(seen),"bytes":total}

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("root",type=Path);p.add_argument("sha");p.add_argument("operation");p.add_argument("format")
    a=p.parse_args()
    print(json.dumps(verify(a.root,a.sha,a.operation,a.format)))
