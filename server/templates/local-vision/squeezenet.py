"""CS05.5: offline SqueezeNet image classification, fixed ImageNet vocabulary.
Not identity, object localization, general visual reasoning or calibrated confidence.
"""
import base64, hashlib, io, json, os, re, sys
from pathlib import Path
MODEL_SHA256="1eeff551a67ae8d565ca33b572fc4b66e3ef357b0eb2863bb9ff47a918cc4088"
MODEL_BYTES=4956208
LABEL_GIT_BLOB="a9e8c7f50d144ef6034d5231709dd3545b10b69c"
def verified(path,limit):
    if path.is_symlink() or not path.is_file() or path.stat().st_size>limit:
        raise ValueError("LOCAL_VISION_FILE_UNAVAILABLE")
    data=path.read_bytes()
    if len(data)>limit: raise ValueError("LOCAL_VISION_FILE_LIMIT")
    return data
def classify(raw,model_path,labels_path):
    import numpy as np
    import onnxruntime as ort
    from PIL import Image,ImageOps
    model=verified(model_path,MODEL_BYTES)
    if len(model)!=MODEL_BYTES or hashlib.sha256(model).hexdigest()!=MODEL_SHA256: raise ValueError("LOCAL_VISION_MODEL_INTEGRITY")
    labels=verified(labels_path,100000)
    if hashlib.sha1(b"blob "+str(len(labels)).encode()+b"\0"+labels).hexdigest()!=LABEL_GIT_BLOB: raise ValueError("LOCAL_VISION_LABEL_INTEGRITY")
    classes=labels.decode("utf8").splitlines()
    if len(classes)!=1000 or any(not re.fullmatch(r"n\d{8} .{1,200}",x) for x in classes): raise ValueError("LOCAL_VISION_LABEL_SCHEMA")
    Image.MAX_IMAGE_PIXELS=2048*2048
    with Image.open(io.BytesIO(raw)) as im:
        if im.format!="PNG" or max(im.size)>2048 or getattr(im,"n_frames",1)!=1: raise ValueError("LOCAL_VISION_INPUT_LIMIT")
        im.load()
        rgba=im.convert("RGBA")
        bg=Image.new("RGBA",rgba.size,"white");bg.alpha_composite(rgba)
        image=ImageOps.fit(bg.convert("RGB"),(224,224),method=Image.Resampling.BILINEAR)
    rgb=np.asarray(image,dtype=np.float32)/255
    rgb=(rgb-np.asarray([.485,.456,.406],dtype=np.float32))/np.asarray([.229,.224,.225],dtype=np.float32)
    tensor=np.ascontiguousarray(rgb.transpose(2,0,1)[None])
    opts=ort.SessionOptions();opts.intra_op_num_threads=1;opts.inter_op_num_threads=1;opts.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL
    session=ort.InferenceSession(model,sess_options=opts,providers=["CPUExecutionProvider"])
    if len(session.get_inputs())!=1 or session.get_providers()!=["CPUExecutionProvider"]: raise ValueError("LOCAL_VISION_MODEL_SCHEMA")
    result=np.asarray(session.run(None,{session.get_inputs()[0].name:tensor})[0],dtype=np.float64).reshape(-1)
    if result.size!=1000 or not np.isfinite(result).all(): raise ValueError("LOCAL_VISION_OUTPUT_SCHEMA")
    if result.min()<0 or abs(result.sum()-1)>1e-3:
        result=np.exp(result-result.max());result/=result.sum()
    top=np.argsort(-result,kind="stable")[:5]
    return {"model":"squeezenet1.1-7","method":"imagenet-1000-center-crop","candidates":[{"index":int(i),"label":classes[i].split(" ",1)[1],"score":round(float(result[i]),6)} for i in top],"limitations":"Closed-set model guesses, not calibrated confidence or identity; cannot establish brand, text or object position."}
def main():
    encoded=sys.stdin.buffer.read(16_000_001)
    if not encoded or len(encoded)>16_000_000: raise ValueError("LOCAL_VISION_INPUT_LIMIT")
    prefix=Path("/opt/sklubot/vision-tools")
    # Trusted deployment paths only, no agent-supplied path.
    model=Path(os.environ.get("SKLUBOT_VISION_SQUEEZENET",str(prefix/"squeezenet1.1-7.onnx")))
    labels=Path(os.environ.get("SKLUBOT_VISION_IMAGENET_LABELS",str(prefix/"synset.txt")))
    print(json.dumps(classify(base64.b64decode(encoded,validate=True),model,labels),ensure_ascii=False))
if __name__=="__main__":
    try: main()
    except Exception as exc:
        print(str(exc)[:180],file=sys.stderr);sys.exit(1)
