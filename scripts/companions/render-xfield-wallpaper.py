# Offline creative asset build, not a runtime dependency.
# From an output directory: python /path/to/repo/scripts/companions/render-xfield-wallpaper.py
# Requires Pillow, numpy, ffmpeg. Generates poster.png and wallpaper.mp4.
# Uses owner-provided official mascots from the repository. No paid generation.
# First render in Higgsfield sandbox verified by ffprobe: 1280x720 H.264, 24fps, 12s, no audio, 237858 bytes.
# Original output hashes (encoding can differ by platform):
# 7af1af671c9c24e4fe5421ef79603381d3ba8b1cf41e6cd55848589a37ba2661  wallpaper.mp4
# bf3e1036c7da3b576a10bfc3e2a1724769feec2103069227fdf0bcf627786aac  poster.png
import math, numpy as np, subprocess
from PIL import Image, ImageFilter, ImageDraw
from pathlib import Path
import sys
ASSET_DIR = Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[2] / 'web/public/companions/256'
W,H=1280,720
FPS,SECS=24,12
x,y=np.meshgrid(np.linspace(0,1,W,dtype=np.float32),np.linspace(0,1,H,dtype=np.float32))
def rgb(h): return np.array(tuple(bytes.fromhex(h)),dtype=np.float32)
base=np.zeros((H,W,3),np.float32)+rgb('f7f4f0')
def glow(arr,c,m):
    return arr*(1-m[...,None])+rgb(c)*m[...,None]
base=glow(base,'cbb4ea',.40*np.exp(-((x-.82)/.32)**2-((y-.24)/.54)**2))
base=glow(base,'f4b8cd',.27*np.exp(-((x-.17)/.31)**2-((y-.81)/.33)**2))
base=glow(base,'b5e3d6',.22*np.exp(-((x-.88)/.34)**2-((y-.92)/.30)**2))
base=glow(base,'b5d3f0',.18*np.exp(-((x-.13)/.24)**2-((y-.15)/.35)**2))
# Scenic layered horizon, deliberately low contrast.
land=Image.new('RGBA',(W,H)); d=ImageDraw.Draw(land)
for pts,col in [
 ([(0,590),(110,515),(187,564),(280,500),(344,552),(455,488),(570,566),(635,515),(754,572),(870,460),(962,537),(1050,430),(1160,533),(1280,462),(1280,720),(0,720)],(174,151,213,39)),
 ([(0,640),(145,584),(245,619),(365,570),(475,623),(615,574),(730,645),(895,564),(1000,612),(1125,552),(1280,600),(1280,720),(0,720)],(225,206,240,100)),
 ([(0,675),(195,633),(338,676),(505,640),(690,682),(835,635),(1005,671),(1150,623),(1280,660),(1280,720),(0,720)],(255,253,251,145))]:
    d.polygon(pts,fill=col)
land=land.filter(ImageFilter.GaussianBlur(2))
# Original mascots, on the periphery, with small amplitude periodic movement.
spec=[('cube-peche',.078,.77,148,.1),('coeur-menthe',.17,.87,159,1.3),('boule-rose',.055,.94,132,2.1),('etoile-violet',.24,.96,117,3.2),('nuage-bleu-ciel',.89,.76,164,1.0),('champignon-lilas',.96,.89,137,2.7),('flamme-corail',.81,.94,135,4.0),('poire-menthe',.91,.99,122,5.1)]
assets=[]
for n,cx,cy,s,p in spec:
    a=Image.open(ASSET_DIR / (n+'.webp')).convert('RGBA')
    bb=a.getchannel('A').getbbox()
    if bb: a=a.crop(bb)
    assets.append((a,cx,cy,s,p))
# Soft beams form an X on the upper right, fading before the text zone.
beam1=np.exp(-((y-(.10+1.00*(x-.54)))/.035)**2)
beam2=np.exp(-((y-(.68-1.11*(x-.54)))/.030)**2)
mask=np.exp(-((x-.82)/.29)**2-((y-.22)/.38)**2)
rng=np.random.default_rng(42)
stars=[(float(rng.uniform(.68,.98)),float(rng.uniform(.04,.44)),float(rng.uniform(1,2.4)),float(rng.uniform(0,2*math.pi))) for _ in range(20)]
def frame(i):
    t=2*math.pi*i/(FPS*SECS)
    arr=glow(base,'ffffff',(.28+.05*math.sin(t))*beam1*mask)
    arr=glow(arr,'ffffff',(.32+.045*math.cos(t))*beam2*mask)
    arr=glow(arr,'f3d9ff',.10*np.exp(-((x-.79)/.22)**2-((y-.20)/.30)**2)*(1+.2*math.cos(t)))
    im=Image.fromarray(np.uint8(np.clip(arr,0,255)),'RGB').convert('RGBA')
    im.alpha_composite(land)
    sparks=Image.new('RGBA',(W,H)); sd=ImageDraw.Draw(sparks)
    for sx,sy,r,p in stars:
        a=int(100+65*math.sin(t+p)); xx=sx*W; yy=sy*H
        sd.ellipse((xx-r,yy-r,xx+r,yy+r),fill=(255,255,255,a))
    im.alpha_composite(sparks)
    for a,cx,cy,s,p in assets:
        scale=1+.022*math.sin(t+p)
        sw=round(s*scale); sh=round(a.height*sw/a.width)
        pic=a.resize((sw,sh),Image.Resampling.LANCZOS)
        pic=pic.rotate(1.7*math.sin(t+p),Image.Resampling.BICUBIC,expand=True)
        px=round(cx*W-pic.width/2+3*math.sin(t+p))
        py=round(cy*H-pic.height/2+6*math.sin(2*t+p))
        im.alpha_composite(pic,(px,py))
    return im.convert('RGB')
poster=frame(0);poster.save('poster.png',optimize=True)
p=subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-threads','3','-preset','veryfast','-crf','22','-pix_fmt','yuv420p','-movflags','+faststart','wallpaper.mp4'],stdin=subprocess.PIPE)
for i in range(FPS*SECS): p.stdin.write(frame(i).tobytes())
p.stdin.close()
if p.wait(): raise SystemExit('ffmpeg failed')
print('rendered',FPS*SECS,'frames')

