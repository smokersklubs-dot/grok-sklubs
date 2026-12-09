"""CS05.6: bounded offline monocular relative inverse-depth analysis.
No network, no metric depth, no user-selected model path.
"""
import base64, hashlib, io, json, os, sys
from pathlib import Path
MODEL_SHA256="afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c"
GRID=16
MAX_MODEL_BYTES=101_000_000

def estimate(raw, model_path):
    import numpy as np
    import onnxruntime as ort
    from PIL import Image
    if model_path.is_symlink() or not model_path.is_file():
        raise ValueError("LOCAL_DEPTH_MODEL_UNAVAILABLE")
    with model_path.open("rb") as f:
        model=f.read(MAX_MODEL_BYTES+1)
    if len(model)>MAX_MODEL_BYTES or hashlib.sha256(model).hexdigest()!=MODEL_SHA256:
        raise ValueError("LOCAL_DEPTH_MODEL_INTEGRITY")
    Image.MAX_IMAGE_PIXELS=1024*1024
    with Image.open(io.BytesIO(raw)) as im:
        if im.format!="PNG" or max(im.size)>1024 or getattr(im,"n_frames",1)!=1:
            raise ValueError("LOCAL_DEPTH_INPUT_LIMIT")
        im.load()
        rgba=im.convert("RGBA")
        bg=Image.new("RGBA",rgba.size,"white")
        bg.alpha_composite(rgba)
        image=bg.convert("RGB")
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=1
    opts.inter_op_num_threads=1
    opts.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL
    session=ort.InferenceSession(model,sess_options=opts,providers=["CPUExecutionProvider"])
    inputs=session.get_inputs()
    if len(inputs)!=1 or inputs[0].type!="tensor(float)" or len(inputs[0].shape)!=4 or session.get_providers()!=["CPUExecutionProvider"]:
        raise ValueError("LOCAL_DEPTH_MODEL_SCHEMA")
    # Keep aspect ratio for dynamic dimensions, bounded to 518 on the long side.
    # A fixed exported graph uses its declared shape.
    shape=inputs[0].shape
    if isinstance(shape[2],int) and isinstance(shape[3],int):
        h,w=shape[2],shape[3]
    else:
        factor=518/max(image.size)
        w,h=(max(14,round(v*factor/14)*14) for v in image.size)
        if isinstance(shape[2],int): h=shape[2]
        if isinstance(shape[3],int): w=shape[3]
    if not (14<=h<=518 and 14<=w<=518 and h%14==0 and w%14==0):
        raise ValueError("LOCAL_DEPTH_MODEL_SIZE")
    rgb=np.asarray(image.resize((w,h),Image.Resampling.BICUBIC),dtype=np.float32)/255
    rgb=(rgb-np.asarray([.485,.456,.406],dtype=np.float32))/np.asarray([.229,.224,.225],dtype=np.float32)
    tensor=np.ascontiguousarray(rgb.transpose(2,0,1)[None])
    result=np.asarray(session.run(None,{inputs[0].name:tensor})[0])
    if result.ndim==3 and result.shape[0]==1: result=result[0]
    elif result.ndim==4 and result.shape[:2]==(1,1): result=result[0,0]
    if result.ndim!=2 or result.size>518*518 or min(result.shape)<2 or not np.isfinite(result).all():
        raise ValueError("LOCAL_DEPTH_OUTPUT_SCHEMA")
    lo,hi=float(result.min()),float(result.max())
    if hi-lo<=1e-8: grid=None
    else:
        normalized=np.clip((result.astype(np.float64)-lo)/(hi-lo),0,1).astype(np.float32)
        small=Image.fromarray(normalized).resize((GRID,GRID),Image.Resampling.BOX)
        grid=[round(float(v),4) for v in np.asarray(small).reshape(-1)]
    return {"model":"depth-anything-v2-small","method":"relative-inverse-depth/1","width":GRID,"height":GRID,"grid":grid,
            "limitations":"Per-image normalized coarse relative inverse depth; larger means nearer, not meters or semantic segmentation."}

def main():
    encoded=sys.stdin.buffer.read(16_000_001)
    if not encoded or len(encoded)>16_000_000: raise ValueError("LOCAL_DEPTH_INPUT_LIMIT")
    path=Path(os.environ.get("SKLUBOT_VISION_DEPTH","/opt/sklubot/vision-tools/depth-anything-v2-small.onnx"))
    print(json.dumps(estimate(base64.b64decode(encoded,validate=True),path),allow_nan=False))

if __name__=="__main__":
    try: main()
    except Exception as exc:
        print(str(exc)[:180],file=sys.stderr);sys.exit(1)
