# Texture tiers from the cleaned 4K textures (and the 8K original for "ultra").
import sys, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
W=sys.argv[1]; tiers=sys.argv[2].split(',')
c4=Image.open(f'{W}/color-clean.png'); o4=Image.open(f'{W}/orm-clean.png')
def jpg(im,size,path,q,sub=2):
  (im if im.size[0]==size else im.resize((size,size),Image.LANCZOS)).save(path,quality=q,optimize=True,subsampling=sub)
if 'mobile' in tiers: jpg(c4,2048,f'{W}/color-mobile.jpg',86); jpg(o4,1024,f'{W}/orm-mobile.jpg',85,0)
if 'desktop' in tiers: jpg(c4,4096,f'{W}/color-desktop.jpg',84); jpg(o4,2048,f'{W}/orm-desktop.jpg',85,0)
if 'ultra' in tiers:
  orig8=np.asarray(Image.open(f'{W}/Color.jpeg').convert('RGB'),dtype=np.float32)
  orig4=np.asarray(Image.open(f'{W}/Color.jpeg').convert('RGB').resize((4096,4096),Image.LANCZOS),dtype=np.float32)
  clean=np.asarray(c4,dtype=np.float32)
  up=lambda a: np.asarray(Image.fromarray(np.clip(a,0,255).astype(np.uint8)).resize((8192,8192),Image.BICUBIC),dtype=np.float32)
  delta=(clean-orig4)*0.5+127.5; delta8=(up(delta)-127.5)*2; del delta
  mask=np.load(f'{W}/mask-4096.npy').astype(np.float32); m8=np.asarray(Image.fromarray((mask*255).astype(np.uint8)).resize((8192,8192),Image.BILINEAR),dtype=np.float32)[...,None]/255
  out=(orig8+delta8)*(1-m8)+up(clean)*m8; del orig8, delta8
  Image.fromarray(np.clip(out,0,255).round().astype(np.uint8)).save(f'{W}/color-ultra.jpg',quality=88,optimize=True)
  del out
  o4.save(f'{W}/orm-ultra.jpg',quality=88,optimize=True,subsampling=0)
