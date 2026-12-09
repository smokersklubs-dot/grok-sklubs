"""CS05.7/8: bounded offline ONNX workers. No model or image downloads at runtime."""
import base64, hashlib, io, json, os, re, sys
from pathlib import Path
import numpy as np
import onnxruntime as ort
from PIL import Image
SR_SHA="1940a93ee08283a0a7286183186357b1688fe9fa8ede74604b424586aaddf112"
OWL_SHA="da62dbb5589017825d5ccd1e369c90ac967430d7963a7f6001f1c374ab44e852"
ROOT=Path("/opt/sklubot/vision-tools")

def verified(path,digest,limit):
    if not re.fullmatch(r"[a-f0-9]{64}",digest or "") or path.is_symlink() or not path.is_file():
        raise ValueError("LOCAL_VISION_ARTIFACT_UNAVAILABLE")
    with path.open("rb") as f: data=f.read(limit+1)
    if len(data)>limit or hashlib.sha256(data).hexdigest()!=digest:
        raise ValueError("LOCAL_VISION_ARTIFACT_INTEGRITY")
    return data

def session(path,digest,limit,*,qualification_cuda_bytes=None):
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=1
    opts.inter_op_num_threads=1
    opts.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL
    # Explicit qualification-only argument. The production stdin protocol cannot select CUDA.
    providers=["CPUExecutionProvider"]
    if qualification_cuda_bytes is not None:
        if type(qualification_cuda_bytes) is not int or not 256*1024**2<=qualification_cuda_bytes<=4*1024**3:
            raise ValueError("LOCAL_VISION_GPU_BUDGET")
        if "CUDAExecutionProvider" not in ort.get_available_providers():
            raise ValueError("LOCAL_VISION_CUDA_UNAVAILABLE")
        opts.add_session_config_entry("session.disable_cpu_ep_fallback","1")
        providers=[("CUDAExecutionProvider",{"device_id":0,"gpu_mem_limit":qualification_cuda_bytes,
                   "arena_extend_strategy":"kSameAsRequested","cudnn_conv_algo_search":"DEFAULT",
                   "cudnn_conv_use_max_workspace":"0","use_tf32":"0"})]
    s=ort.InferenceSession(verified(path,digest,limit),sess_options=opts,providers=providers)
    s.disable_fallback()
    actual=s.get_providers()
    if qualification_cuda_bytes is None:
        if actual!=["CPUExecutionProvider"]: raise ValueError("LOCAL_VISION_PROVIDER")
    elif not actual or actual[0]!="CUDAExecutionProvider":
        raise ValueError("LOCAL_VISION_CUDA_FALLBACK")
    return s

def rgba(raw,limit):
    Image.MAX_IMAGE_PIXELS=limit*limit
    with Image.open(io.BytesIO(raw)) as im:
        if im.format!="PNG" or max(im.size)>limit or getattr(im,"n_frames",1)!=1: raise ValueError("LOCAL_VISION_INPUT")
        im.load()
        return im.convert("RGBA")

def rgb_on_white(im):
    bg=Image.new("RGBA",im.size,"white")
    bg.alpha_composite(im)
    return bg.convert("RGB")

def upscale(raw,path,*,qualification_cuda_bytes=None,qualification_hd=False):
    # HD is qualification-only until central resource admission and output storage are verified.
    im=rgba(raw,1024 if qualification_hd is True else 512)
    if im.width*im.height>(1024*768 if qualification_hd is True else 512*512):
        raise ValueError("SR_PIXEL_BUDGET")
    s=session(path,SR_SHA,5_000_000,qualification_cuda_bytes=qualification_cuda_bytes)
    return upscale_frame(im,s)

def upscale_frame(im,s):
    # Internal shared inference path for bounded, sequential frame processing.
    w,h=im.size
    if im.mode!="RGBA" or max(w,h)>1024 or w*h>1024*768: raise ValueError("SR_PIXEL_BUDGET")
    if len(s.get_inputs())!=1: raise ValueError("SR_INPUT_SCHEMA")
    # Keep tile memory bounded; overlap context is cropped, not independently blended.
    rgb=np.asarray(rgb_on_white(im),dtype=np.float32)/255
    output=np.empty((h*4,w*4,3),dtype=np.uint8)
    for y in range(0,h,128):
        for x in range(0,w,128):
            x1,y1=min(w,x+128),min(h,y+128)
            a,b,c,d=max(0,x-24),max(0,y-24),min(w,x1+24),min(h,y1+24)
            tensor=np.ascontiguousarray(rgb[b:d,a:c].transpose(2,0,1)[None])
            result=np.asarray(s.run(None,{s.get_inputs()[0].name:tensor})[0])
            if result.shape!=(1,3,(d-b)*4,(c-a)*4) or not np.isfinite(result).all(): raise ValueError("SR_OUTPUT_SCHEMA")
            tile=result[0].transpose(1,2,0)[(y-b)*4:(y1-b)*4,(x-a)*4:(x1-a)*4]
            output[y*4:y1*4,x*4:x1*4]=np.rint(np.clip(tile,0,1)*255).astype(np.uint8)
    result=Image.fromarray(output,"RGB").convert("RGBA")
    result.putalpha(im.getchannel("A").resize((w*4,h*4),Image.Resampling.LANCZOS))
    out=io.BytesIO();result.save(out,format="PNG")
    if out.tell()>20_000_000: raise ValueError("SR_OUTPUT_BYTE_BUDGET")
    return out.getvalue()

def detect(raw,queries,path,tokenizer_path,tokenizer_digest,*,qualification_cuda_bytes=None):
    from tokenizers import Tokenizer
    if not isinstance(queries,list) or not 1<=len(queries)<=4 or any(not isinstance(q,str) or not 1<=len(q.strip())<=80 for q in queries):
        raise ValueError("OWL_QUERY_LIMIT")
    im=rgba(raw,1024)
    tok=Tokenizer.from_str(verified(tokenizer_path,tokenizer_digest,10_000_000).decode("utf8"))
    tok.no_truncation();tok.no_padding()
    ids=[];masks=[]
    for q in queries:
        t=tok.encode(q.strip(),add_special_tokens=True).ids
        if not 2<=len(t)<=16 or t[0]!=49406 or t[-1]!=49407: raise ValueError("OWL_QUERY_TOKEN_LIMIT")
        ids.append(t+[0]*(16-len(t)));masks.append([1]*len(t)+[0]*(16-len(t)))
    rgb=np.asarray(rgb_on_white(im).resize((768,768),Image.Resampling.BICUBIC),dtype=np.float32)/255
    rgb=(rgb-np.array([.48145466,.4578275,.40821073],dtype=np.float32))/np.array([.26862954,.26130258,.27577711],dtype=np.float32)
    s=session(path,OWL_SHA,160_000_000,qualification_cuda_bytes=qualification_cuda_bytes)
    feed={"input_ids":np.array(ids,dtype=np.int64),"attention_mask":np.array(masks,dtype=np.int64),"pixel_values":np.ascontiguousarray(rgb.transpose(2,0,1)[None])}
    if set(feed)!=set(i.name for i in s.get_inputs()): raise ValueError("OWL_INPUT_SCHEMA")
    out=dict(zip((o.name for o in s.get_outputs()),s.run(None,feed)))
    logits=np.asarray(out.get("logits"));boxes=np.asarray(out.get("pred_boxes"))
    if logits.shape!=(1,576,len(queries)) or boxes.shape!=(1,576,4) or not np.isfinite(logits).all() or not np.isfinite(boxes).all(): raise ValueError("OWL_OUTPUT_SCHEMA")
    scores=1/(1+np.exp(-np.clip(logits[0],-60,60)))
    candidates=[]
    for i,box in enumerate(boxes[0]):
        j=int(np.argmax(scores[i]));score=float(scores[i,j])
        if score<.15: continue
        x,y,w,h=map(float,box)
        rect=[max(0,min(1,x-w/2)),max(0,min(1,y-h/2)),max(0,min(1,x+w/2)),max(0,min(1,y+h/2))]
        if rect[2]>rect[0] and rect[3]>rect[1]: candidates.append((score,j,rect))
    def iou(a,b):
        inter=max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))
        return inter/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-inter)
    result=[]
    for score,j,rect in sorted(candidates,key=lambda v:-v[0]):
        if any(j==old[1] and iou(rect,old[2])>.5 for old in result): continue
        result.append((score,j,rect))
        if len(result)>=20: break
    return {"model":"owlvit-base-patch32-int8","detections":[{"query":j,"score":round(score,6),"box":rect} for score,j,rect in result],
            "limitations":"Uncalibrated text-conditioned proposals; no identity or verification."}

def main():
    data=sys.stdin.buffer.read(16_000_001)
    if not data or len(data)>16_000_000: raise ValueError("LOCAL_VISION_INPUT_LIMIT")
    req=json.loads(data)
    raw=base64.b64decode(req["image"],validate=True)
    if req["task"]=="upscale":
        sys.stdout.buffer.write(upscale(raw,ROOT/"realesr-general-x4v3.onnx"))
    elif req["task"]=="detect":
        print(json.dumps(detect(raw,req["queries"],ROOT/"owlvit-int8.onnx",ROOT/"owlvit-tokenizer.json",os.environ.get("SKLUBOT_OWL_TOKENIZER_SHA256","")),allow_nan=False))
    else: raise ValueError("LOCAL_VISION_TASK")
if __name__=="__main__":
    try: main()
    except Exception as exc:
        print(str(exc)[:180],file=sys.stderr);sys.exit(1)
