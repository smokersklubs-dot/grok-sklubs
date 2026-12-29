"""Generate app icons from the approved ollobu portrait. Requires Pillow."""
from pathlib import Path
from base64 import b64encode
from io import BytesIO
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web/public'
MOBILE = ROOT / 'mobile/assets'
COMPANION = ROOT / 'companion'
source = Image.open(WEB / 'ollobu-mark.jpg').convert('RGB')
background = source.getpixel((0, 0))

def icon(size, safe=False):
    if not safe:
        return ImageOps.fit(source, (size, size), Image.Resampling.LANCZOS)
    # PWA crop and adaptive Android launcher: keep the complete face in the central safe area.
    width = round(size * .66)
    out = Image.new('RGB', (size, size), background)
    out.paste(icon(width), ((size - width) // 2, (size - width) // 2))
    return out

def png(path, size, safe=False):
    icon(size, safe).save(path, optimize=True)

def svg(path, safe=False):
    photo = BytesIO()
    icon(192, safe).save(photo, 'JPEG', quality=89, optimize=True)
    data = b64encode(photo.getvalue()).decode('ascii')
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><image width="192" height="192" href="data:image/jpeg;base64,{data}"/></svg>\n')

for name, size, safe in [('icon-192.png',192,False),('icon-512.png',512,False),('icon-maskable-512.png',512,True),('apple-touch-icon.png',180,False)]:
    png(WEB / name, size, safe)
svg(WEB / 'icon.svg')
svg(WEB / 'icon-maskable.svg', True)
icon(64).save(WEB / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
for name, size in [('icon.png',1024),('splash-icon.png',512),('favicon.png',48)]:
    png(MOBILE / name, size)
Image.new('RGB', (1024, 1024), background).save(MOBILE / 'android-icon-background.png')
layer = Image.new('RGBA', (1024, 1024))
layer.paste(icon(640), (192,192))
layer.save(MOBILE / 'android-icon-foreground.png', optimize=True)
# Android's themed and status icons must have a simple one-colour alpha mask.
def mono(dims):
    x=Image.new('RGBA',(dims,dims)); d=ImageDraw.Draw(x)
    f=lambda *args: tuple(round(v*dims) for v in args)
    d.ellipse(f(.29,.29,.71,.71),fill='white')
    d.ellipse(f(.38,.42,.46,.51), fill=(0,0,0,0))
    d.ellipse(f(.54,.42,.62,.51), fill=(0,0,0,0))
    d.arc(f(.42,.49,.58,.60),0,180,fill=(0,0,0,0),width=max(1,round(.024*dims)))
    return x
mono(1024).save(MOBILE / 'android-icon-monochrome.png', optimize=True)
mono(96).save(MOBILE / 'notification-icon.png', optimize=True)
png(ROOT / 'mobile/store/icon-512.png',512)
for size in [16,24,32,48,64,128,256,512]:
    png(COMPANION / f'build/icons/{size}x{size}.png',size)
png(COMPANION / 'build/icon.png',1024)
png(COMPANION / 'assets/icon.png',512)
icon(256).save(COMPANION / 'build/icon.ico',sizes=[(s,s) for s in [16,24,32,48,64,128,256]])
icon(1024).save(COMPANION / 'build/icon.icns')
for path in (COMPANION / 'assets').glob('tray-*.png'):
    size=Image.open(path).width
    mode=path.stem.split('@')[0].removeprefix('tray-')
    if mode=='template':
        continue
    pic=icon(size)
    if mode=='paused':
        pic=ImageOps.grayscale(pic).convert('RGB')
    color={'active':'#27ad73','paused':'#a3a6ad','unread':'#ef505d'}.get(mode)
    if color:
        d=ImageDraw.Draw(pic)
        d.ellipse((size*.63,0,size-1,size*.38),fill='white')
        d.ellipse((size*.67,size*.04,size*.95,size*.33),fill=color)
    pic.save(path,optimize=True)
canvas=Image.new('RGB',(1200,630),background)
canvas.paste(icon(630),(570,0))
draw=ImageDraw.Draw(canvas)
font=ImageFont.truetype('DejaVuSans-Bold.ttf',100)
draw.text((65,230),'ollobu',font=font,fill='#f9ecff')
canvas.save(WEB / 'promo/ollobu-og.jpg','JPEG',quality=90,optimize=True)
