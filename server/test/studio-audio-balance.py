import runpy, sys

import io, math, os, struct, wave, array
def tone(left,right,seconds=.25):
    buf=io.BytesIO()
    with wave.open(buf,"wb") as w:
        w.setnchannels(2);w.setsampwidth(2);w.setframerate(48000)
        vals=array.array("h")
        for i in range(round(48000*seconds)):
            vals.extend([round(2000*math.sin(2*math.pi*left*i/48000)),round(2000*math.sin(2*math.pi*right*i/48000))])
        w.writeframes(vals.tobytes())
    return buf.getvalue()
class MemTemp:
    def __init__(self): self.fd=os.memfd_create("ollobu-balance-output")
    def __truediv__(self,name):
        assert name=="soundtrack.wav"
        return f"/proc/{os.getpid()}/fd/{self.fd}"
def runmix(mixer,clips,seconds=.25):
    assets={}
    try:
        for name,freq in [("a",(440,552)),("b",(660,772)),("c",(1000,1100))]:
            fd=os.memfd_create("ollobu-balance-input");os.write(fd,tone(*freq));os.lseek(fd,0,os.SEEK_SET);assets[name]=fd
        temp=MemTemp()
        try:
            mixer(clips,{name:f"/proc/{os.getpid()}/fd/{fd}" for name,fd in assets.items()},seconds,temp)
            os.lseek(temp.fd,0,os.SEEK_SET);data=os.read(temp.fd,1_000_000)
            with wave.open(io.BytesIO(data),"rb") as w:
                assert w.getnchannels()==2 and w.getframerate()==48000
                vals=array.array("h");vals.frombytes(w.readframes(w.getnframes()))
                return (vals[0::2],vals[1::2])
        finally:os.close(temp.fd)
    finally:
        for fd in assets.values():os.close(fd)
base={"path":"a","start":0,"inPoint":0,"outPoint":.25}
def rms(s):return math.sqrt(sum(x*x for x in s)/len(s))
def amp(s,hz):return abs(sum(x*complex(math.cos(2*math.pi*hz*i/48000),-math.sin(2*math.pi*hz*i/48000)) for i,x in enumerate(s)))*2/len(s)
def checks(mixer):
    normal=runmix(mixer,[base])
    center=runmix(mixer,[dict(base,balance=0)])
    assert normal==center,"center must preserve original samples"
    right=runmix(mixer,[dict(base,balance=1)])
    assert max(map(abs,right[0]))==0 and right[1]==normal[1],"right balance did not isolate the original right channel"
    left=runmix(mixer,[dict(base,balance=-1)])
    assert max(map(abs,left[1]))==0 and left[0]==normal[0]
    half=runmix(mixer,[dict(base,balance=.5)])
    assert abs(rms(half[0])/rms(normal[0])-.5)<.001 and half[1]==normal[1]
    pair=runmix(mixer,[dict(base,balance=1),dict(base,path="b",balance=-1)])
    assert amp(pair[0],660)>1900 and amp(pair[0],440)<2 and amp(pair[0],552)<2 and amp(pair[1],552)>1900 and amp(pair[1],772)<2 and amp(pair[1],660)<2
    delay=runmix(mixer,[dict(base,balance=1,start=.1,outPoint=.2)],.4)
    assert len(delay[0])==19200 and max(map(abs,delay[1][:4800]))==0 and max(map(abs,delay[1][4800:14400]))>1900 and max(map(abs,delay[1][14400:]))==0
    print("FFmpeg: center exact; full L/R isolation; half attenuation; 2 independent tones; delay and duration verified")


def check_timing(mixer):
    sr=48000
    def clip(start,length,speed,**kw):
        return dict(base,start=start,inPoint=.04,outPoint=.04+length,speed=speed,**kw)
    def bounded(c,seconds):
        a,b=runmix(mixer,[c],seconds)
        start=round(c["start"]*sr)
        end=start+round((c["outPoint"]-c["inPoint"])/c["speed"]*sr)
        assert len(a)==len(b)==round(seconds*sr)
        for channel in (a,b):
            assert not any(channel[:start]),"sound before timeline start"
            assert rms(channel[start:end])>400,"allowed short speed clip became silent"
            assert not any(channel[end:]),"sound leaked past timeline end"
        return a[start:end],b[start:end]
    # At high speed the allowed minimum source trim is 40 ms → 10 ms.
    bounded(clip(.1,.04,4,path="c"),.3)
    bounded(clip(.1,.12,4,path="c"),.3)
    # WSOLA needs enough context to flush a short slowed sound.
    a,b=bounded(clip(.1,.04,.25,path="c"),.4)
    assert rms(a[-round(.04*sr):])>500,"slow speed lost the final audible region"
    # Pitch preservation and deliberate pitch changes stay distinct.
    a,_=bounded(clip(.05,.16,.5),.5)
    high=a[round(.05*sr):round(.25*sr)]
    assert amp(high,440)>1000 and amp(high,220)<100,"pitch preservation changed tone frequency"
    a,_=bounded(clip(.05,.16,.5,pitch=True),.5)
    low=a[round(.05*sr):round(.25*sr)]
    assert amp(low,220)>1000 and amp(low,440)<100,"explicit pitch change was not retained"
    # Next independent clip must be identical to its isolated export after the cut.
    first=clip(.1,.12,4,path="c")
    second=dict(base,path="b",start=.13,inPoint=.02,outPoint=.12)
    combined=runmix(mixer,[first,second],.4)
    reference=runmix(mixer,[second],.4)
    cut=round(second["start"]*sr)
    assert combined[0][cut:]==reference[0][cut:] and combined[1][cut:]==reference[1][cut:],"retimed clip overlapped the next cut"
    print("FFmpeg: short tempo survives, exact sample cut, slow flush, pitch choice and adjacent clip verified")


def check_mp4(mixer):
    # The same immutable VideoProject assembler invoked by render.py, with a
    # diagnostic picture instead of Chromium. No provider or original media.
    from pathlib import Path
    import json, subprocess, tempfile
    project_type=runpy.run_path(str(Path(sys.argv[1]).with_name("video_project.py")))["VideoProject"]
    with tempfile.TemporaryDirectory(prefix="studio-tempo-export-") as directory:
        temp=Path(directory)
        source=temp/"tone.wav"
        source.write_bytes(tone(1000,1100))
        c=dict(base,path="tone",start=.1,inPoint=.04,outPoint=.08,speed=4)
        audio=mixer([c],{"tone":source},.4,temp)
        picture=temp/"picture.mp4"
        subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i","color=c=gray:s=160x90:r=25:d=0.4",
                        "-c:v","libx264","-threads","1","-pix_fmt","yuv420p",str(picture)],check=True)
        project=project_type(temp/"project")
        revision=project.create_revision({"project_id":"diagnostic","settings":{"width":160,"height":90,"fps":25,"bgm_volume":1},
            "scenes":[{"id":"one","duration":.4,"footage":str(picture)}],"bgm":audio})
        export=project.render(revision["revision_id"])["export"]["path"]
        meta=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(export)]))
        streams={x["codec_type"]:x for x in meta["streams"]}
        assert (streams["video"]["codec_name"],streams["video"]["width"],streams["video"]["height"])==("h264",160,90)
        assert streams["audio"]["codec_name"]=="aac" and abs(float(meta["format"]["duration"])-.4)<.06
        pcm=subprocess.check_output(["ffmpeg","-v","error","-i",str(export),"-map","0:a:0","-ar","48000","-ac","2","-f","s16le","pipe:1"])
        samples=array.array("h");samples.frombytes(pcm)
        assert rms(samples[2*4800:2*5280])>200,"retimed audio missing from final MP4"
        # AAC can have a small analysis-window tail; there must be no energy
        # well after the edit, and no unrelated media was included.
        assert rms(samples[2*9600:2*12000])<20,"retimed audio leaked into later MP4 segment"
    print("FFmpeg: immutable VideoProject MP4 contains retimed audio")


renderer=runpy.run_path(sys.argv[1])
for bad in (None, True, float("nan"), -1.01, 1.01, "0,volume=100"):
    try:
        renderer["balance_filter"]({"balance":bad})
    except ValueError:
        continue
    raise AssertionError("invalid balance accepted")
checks(renderer["mix_tracks"])
check_timing(renderer["mix_tracks"])
check_mp4(renderer["mix_tracks"])
