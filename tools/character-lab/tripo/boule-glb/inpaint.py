# Erase the painted eyes and mouth of Boule 01's textures by cloning neighbouring fur, located in 3D.
# Inputs: posfull.f32 (UV-space position+normal map, N x N), Color/ORM/NormalGL textures. Outputs N x N PNGs.
import numpy as np, sys, json
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
W=sys.argv[1]; N=int(sys.argv[2]) if len(sys.argv)>2 else 2048
m=np.fromfile(f'{W}/posfull{N if N!=2048 else ""}.f32',np.float32).reshape(N,N,6)
cov=~np.isnan(m[...,0])
def load(name, mode): return np.asarray(Image.open(f'{W}/{name}').convert(mode).resize((N,N),Image.LANCZOS)).astype(np.float32)
color=load('Color.jpeg','RGB'); orm=load('ORM.jpeg','RGB'); nrm=np.zeros_like(orm)  # the normal map is flat: dropped
lum=(color/255)@np.array([.299,.587,.114],np.float32)
X=np.where(cov,m[...,0],9); Y=np.where(cov,m[...,1],9); Z=np.where(cov,m[...,2],-9); NZ=np.where(cov,m[...,5],-1)
front=cov&(Z>0.05)&(NZ>0.15)
# Front grid (projection along Z, 1 mm cells): the frontmost texel of each cell.
C=0.001*2048/N; gx0,gy0=-0.5,0.0; GW,GH=int(1.0/C),int(0.92/C)
fi=np.flatnonzero(front.ravel())
cx=((X.ravel()[fi]-gx0)/C).astype(int); cy=((Y.ravel()[fi]-gy0)/C).astype(int)
ok=(cx>=0)&(cx<GW)&(cy>=0)&(cy<GH); fi,cx,cy=fi[ok],cx[ok],cy[ok]
o=np.argsort(Z.ravel()[fi]); grid=np.full((GH,GW),-1,np.int64); grid[cy[o],cx[o]]=fi[o]
for _ in range(12):  # close holes from neighbours
  hole=grid<0
  if not hole.any(): break
  for dy,dx in [(0,1),(0,-1),(1,0),(-1,0)]:
    sh=np.roll(np.roll(grid,dy,0),dx,1); fill=hole&(sh>=0); grid[fill]=sh[fill]; hole=grid<0
def source_of(px,py):
  gx=np.clip(((px-gx0)/C).round().astype(int),0,GW-1); gy=np.clip(((py-gy0)/C).round().astype(int),0,GH-1); return grid[gy,gx]
ty=np.arange(N*N)
out={'color':color.reshape(-1,3).copy(),'orm':orm.reshape(-1,3).copy(),'nrm':nrm.reshape(-1,3).copy()}
src={'color':color.reshape(-1,3),'orm':orm.reshape(-1,3),'nrm':nrm.reshape(-1,3)}
Xr,Yr,Zr=X.ravel(),Y.ravel(),Z.ravel(); covr=cov.ravel()&(Zr>0.12)
report={}
def apply(weight, shift, name):
  sel=np.flatnonzero(weight>0)
  s=source_of(Xr[sel]+shift[0],Yr[sel]+shift[1]); good=s>=0; sel,s=sel[good],s[good]; w=weight[sel][:,None]
  # colour correction: mean of a ring just outside the region vs mean of the cloned source
  ring=np.flatnonzero(ring_mask[name]); 
  for k in out:
    cloned=src[k][s]
    if k!='nrm':
      delta=src[k][ring].mean(0)-cloned[w[:,0]>0.99].mean(0); cloned=cloned+delta
    out[k][sel]=out[k][sel]*(1-w)+cloned*w
  report[name]={'texels':int(len(sel)),'shift':shift}
weights={}; ring_mask={}
# Eyes: discs around the painted iris centres (measured on the position map), full inside 0.074 m, feathered to 0.088.
EYES={'left':(-0.1261,0.5778),'right':(0.1235,0.5762)}
for name,(ex,ey) in EYES.items():
  d=np.hypot(Xr-ex,Yr-ey); w=np.clip((0.094-d)/(0.094-0.080),0,1)*covr; w=w*w*(3-2*w)
  weights[name]=w; ring_mask[name]=covr&(d>0.096)&(d<0.11)
# Mouth: distance to the painted stroke (dark texels in the mouth box), full within 7 mm, feathered to 14 mm.
mb=covr&(Xr>-0.075)&(Xr<0.07)&(Yr>0.455)&(Yr<0.515)&(lum.ravel()<0.42)&(np.hypot(Xr-EYES['left'][0],Yr-EYES['left'][1])>0.09)&(np.hypot(Xr-EYES['right'][0],Yr-EYES['right'][1])>0.09)
D=np.flatnonzero(mb); P=np.c_[Xr[D],Yr[D]]
box=np.flatnonzero(covr&(Xr>-0.1)&(Xr<0.1)&(Yr>0.43)&(Yr<0.54))
dmin=np.full(len(box),1.0)
for i in range(0,len(P),256):
  q=P[i:i+256]; dd=np.sqrt(((np.c_[Xr[box],Yr[box]][:,None,:]-q[None])**2).sum(-1)).min(1); dmin=np.minimum(dmin,dd)
wm=np.zeros(N*N,np.float32); w=np.clip((0.019-dmin)/(0.019-0.010),0,1); wm[box]=w*w*(3-2*w)
weights['mouth']=wm; ring_mask['mouth']=np.zeros(N*N,bool); ring_mask['mouth'][box[(dmin>0.021)&(dmin<0.033)]]=True
apply(weights['left'],(-0.035,-0.18),'left'); apply(weights['right'],(0.035,-0.18),'right'); apply(weights['mouth'],(0.0,-0.06),'mouth')
# Arms: the outer faces of both arms are paler (washed-out albedo, a Tripo texture defect). Transfer the mean and
# spread of the neighbouring side fur onto them, feathered across the arm/body crease.
NXr=np.where(cov,m[...,3],0).ravel()
for side in (-1,1):
  ax=Xr*side
  w=np.clip((ax-0.385)/0.03,0,1)*(cov.ravel()&(Yr>0.08)&(Yr<0.48)&(Zr>-0.2)&(Zr<0.25)); w=w*w*(3-2*w)
  ref=cov.ravel()&(ax>0.30)&(ax<0.375)&(Yr>0.15)&(Yr<0.42)&(NXr*side>0.3)&((Zr<-0.08)|(Zr>0.19))
  core=w>0.99
  if core.sum()<50 or ref.sum()<50: continue
  c=out['color']; mu_a,sd_a=c[core].mean(0),c[core].std(0)+1e-3; mu_r,sd_r=c[ref].mean(0),c[ref].std(0)
  sel=np.flatnonzero(w>0); fixed=(c[sel]-mu_a)/sd_a*sd_r+mu_r
  k=0.75*w[sel][:,None]; c[sel]=c[sel]*(1-k)+fixed*k
  report[f'arm{side}']={'texels':int(len(sel)),'from':mu_a.round(1).tolist(),'to':mu_r.round(1).tolist()}
np.save(f'{W}/mask-{N}.npy',np.clip(sum(weights.values()),0,1).reshape(N,N).astype(np.float16))
for k,f in [('color','color-clean.png'),('orm','orm-clean.png')]:
  Image.fromarray(np.clip(out[k],0,255).round().astype(np.uint8).reshape(N,N,3)).save(f'{W}/{f}')
json.dump({'eyes':EYES,'mouthDarkTexels':int(len(D)),'regions':report},open(f'{W}/inpaint-report.json','w'),indent=1)
print(json.dumps(report))
