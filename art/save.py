# PNG from the renderer -> small WebP for the app, a little richer in colour.
import os, sys, glob; from PIL import Image, ImageEnhance
D="/home/claude/hearth/src/games/art"; os.makedirs(D, exist_ok=True); tot=0
def sat(im, c, k): a=im.getchannel("A"); r=ImageEnhance.Contrast(ImageEnhance.Color(im.convert("RGB")).enhance(c)).enhance(k); r.putalpha(a); return r
from PIL import ImageFilter, ImageChops, ImageDraw
def halo(im, col, r, o): # a soft line around a piece, so that it stands out on a board of its own colour
    a=im.getchannel("A").point(lambda v: 255 if v>225 else 0); d=a.filter(ImageFilter.MaxFilter(2*r+1)).filter(ImageFilter.GaussianBlur(r*.55)).point(lambda v: int(v*o)); b=Image.new("RGBA", im.size, col+(0,)); b.putalpha(d); return Image.alpha_composite(b, im)
def feather(im, m): # shadows end softly instead of at the edge of the picture
    w,h=im.size; k=Image.new("L",(w,h),0); ImageDraw.Draw(k).rectangle((m,m,w-m-1,h-m-1),fill=255); k=k.filter(ImageFilter.GaussianBlur(m*.5)); a=ImageChops.multiply(im.getchannel("A"),k); im=im.copy(); im.putalpha(a); return im
names={os.path.basename(f)[:-4] for d in ("/tmp/draft","/home/claude/art/out") for f in glob.glob(d+"/*.png")}
for n in sorted(names):
    f=f"/home/claude/art/out/{n}.png"; draft=not os.path.exists(f); f=f if not draft else f"/tmp/draft/{n}.png"; im=Image.open(f).convert("RGBA")
    w=n.startswith("ch_w") or n in ("go_b","go_w0","go_w1","go_w2","bone","diew1","diew2","diew3","diew4","diew5","diew6","pin")
    c,k=(1.12,1.04) if w else (1.1,1.03) if n in ("chess","checkers","go","back","carrom","pool","market","sea") else (1.3,1.05) if n.startswith(("st","el","t_","t1","t2","t3","t4","t5","tile","b_")) else (1.22,1.05)
    q=80 if im.width>500 else 88; im=sat(im,c,k)
    if n.startswith(("ch_","pw","dr_","go_","ca_","die","chip","bone")): im=feather(im, max(3, im.width//24))
    if n.startswith("tile_"): im=feather(im, 16)
    if n.startswith("ch_w"): im=halo(im,(40,22,10),3,.8)
    if n.startswith("ch_k"): im=halo(im,(255,240,210),2,.55)
    if n.startswith("pw"): im=halo(im,(255,255,255),3,.95)
    im.save(f"{D}/{n}.webp", quality=q, method=6, alpha_quality=90); tot+=os.path.getsize(f"{D}/{n}.webp")
    if draft: print("draft", n)
print(len(names), "pictures", round(tot/1e3), "KB")
