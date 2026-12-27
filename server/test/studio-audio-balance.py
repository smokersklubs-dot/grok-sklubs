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
        for name,freq in [("a",(440,552)),("b",(660,772))]:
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

renderer=runpy.run_path(sys.argv[1])
for bad in (None, True, float("nan"), -1.01, 1.01, "0,volume=100"):
    try:
        renderer["balance_filter"]({"balance":bad})
    except ValueError:
        continue
    raise AssertionError("invalid balance accepted")
checks(renderer["mix_tracks"])
