# Lab-match pass for zombie fungus, v2: only where fungus really is.
# Zones: around the prop the fungus grows on (found by its colour), plus kit pods stamped at tracked spots.
# The face, head and any other skin are never touched.
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
HI=(0xde,0xfa,0xbe); LT=(0xc6,0xe8,0xa8); BODY=(0xa0,0xc4,0x8c); GLOW=np.array((0x96,0xec,0x96),float)
K8=np.ones((3,3),bool)
def hls(a):
    r,g,b=[a[:,:,i]/255.0 for i in range(3)]
    mx=np.maximum(np.maximum(r,g),b); mn=np.minimum(np.minimum(r,g),b); l=(mx+mn)/2
    d=mx-mn; s=np.where(d==0,0,d/np.where(l<=0.5,mx+mn+1e-9,2-mx-mn+1e-9)); return l,s
def prop_blob(a, min_area=15):
    """largest brown blob = the briefcase"""
    r,g,b,al=[a[:,:,i] for i in range(4)]
    brown=(al>0)&(r>g)&(g>b)&(r-b>=18)&(r<125)&(r>45)
    lab,n=ndi.label(brown,structure=K8)
    if not n: return np.zeros(brown.shape,bool)
    sizes=ndi.sum(brown,lab,range(1,n+1)); k=int(np.argmax(sizes))
    return (lab==k+1) if sizes[k]>=min_area else np.zeros(brown.shape,bool)
def glowpass(im, halo=True, zone_px=8, extra_zones=(), zone=None):
    a=np.array(im.convert('RGBA')).astype(float); r,g,b,al=[a[:,:,i] for i in range(4)]
    l,s=hls(a); op=al>0
    if zone is None:
        zone=ndi.binary_dilation(prop_blob(a),structure=K8,iterations=zone_px)
    for (x,y,rad) in extra_zones:
        yy,xx=np.ogrid[:a.shape[0],:a.shape[1]]; zone=zone|((xx-x)**2+(yy-y)**2<=rad*rad)
    greenish=op&(g>r+14)&(g>b+14)&zone
    body=greenish&(l<0.76)&(((l>=0.60)&(s>=0.30))|((l>=0.50)&(s>=0.38)))
    hi=greenish&(l>=0.76)&ndi.binary_dilation(body,structure=K8)
    core=body|hi
    out=a.copy(); out[hi,:3]=HI; out[body,:3]=LT
    shade=greenish&~core&ndi.binary_dilation(core)&(l>=0.40)
    out[shade,:3]=BODY
    pod=core|shade
    if not pod.any(): return Image.fromarray(out.astype('uint8')),0
    dist=ndi.distance_transform_cdt(~pod,metric='chessboard')
    dark=(r+g+b)<110
    for d,k in ((1,0.42),(2,0.26),(3,0.12)):
        m=op&~pod&~dark&(dist==d)&ndi.binary_dilation(zone,structure=K8,iterations=3)
        out[m,:3]=out[m,:3]*(1-k)+GLOW*k
    if halo:
        for d,alpha in ((1,44),(2,22)):
            m=(~op)&(dist==d); out[m,:3]=GLOW; out[m,3]=alpha
    return Image.fromarray(np.clip(out,0,255).astype('uint8')), int(core.sum())

# ---- helpers used for the Career zombie walk (2026-12-02) ----
S8=np.ones((3,3),bool)
def unit(a, xmax=28, ymin=24):
    """the prop-arm unit: the briefcase + the infected arm/hand stuck to it + their outlines.
    Pass ndi.binary_dilation(unit(frame)[0], iterations=3) as `zone` to glowpass so the pass
    follows the arm while it swings and never reaches the face."""
    a=a.astype(float); r,g,b,al=[a[:,:,i] for i in range(4)]
    pb=prop_blob(a)
    if not pb.any(): return pb,pb
    ys,xs=np.nonzero(pb); cx=xs.mean()
    reg=np.zeros_like(pb); reg[ymin:, :int(round(cx))+xmax-17+1]=True
    green=(al>0)&(g>r+12)&(g>b+12)
    cand=(pb|green)&reg
    lab,k=ndi.label(cand,structure=S8)
    keep=np.zeros_like(cand); near=ndi.binary_dilation(pb,structure=S8,iterations=2)
    for i in range(1,k+1):
        if (near&(lab==i)).any(): keep|=lab==i
    dark=(al>0)&(r+g+b<150)
    out=dark&ndi.binary_dilation(keep,structure=S8)&reg
    return ndi.binary_fill_holes(keep|out)&(al>0), pb

# kit 'mid' pod (fungus_kit.py colours), stamped on the front thigh at a tracked spot
_R=(0x34,0x54,0x34,255); _B=(0x98,0xcc,0x84,255); _H=(0xce,0xee,0xba,255)
_MID=[".RR.","RBHR","RBBR",".RR."]
def thigh_spot(im, x0=26, y0=40, y1=58):
    """centre of PixelLab's remnant of the front-thigh pod (largest bright green blob in the leg zone)"""
    a=np.array(im.convert('RGBA')).astype(float); r,g,b,al=[a[:,:,i] for i in range(4)]
    l,s=hls(a); m=(al>0)&(g>r+12)&(g>b+12)&(l>=0.40)
    z=np.zeros_like(m); z[y0:y1,x0:]=True; m&=z
    lab,k=ndi.label(m,structure=S8)
    if k==0: return None
    sizes=ndi.sum(m,lab,range(1,k+1)); m=lab==(int(np.argmax(sizes))+1)
    ys,xs=np.nonzero(m); w=l[ys,xs]**3
    return float((xs*w).sum()/w.sum()), float((ys*w).sum()/w.sum())
def stamp_thigh(im, spot):
    im=im.copy(); px=im.load(); x0=int(round(spot[0]-1.5)); y0=int(round(spot[1]-1.5))
    for j,row in enumerate(_MID):
        for i,ch in enumerate(row):
            if ch=='.': continue
            x,y=x0+i,y0+j
            if px[x,y][3]==0: continue           # never outside his outline
            px[x,y]={'R':_R,'B':_B,'H':_H}[ch]
    return im
def career_zombie_frame(im, thigh):
    """one finished Career zombie frame: thigh pod stamped, Lab-match glow + halo on the briefcase arm and the thigh pod only"""
    u,_=unit(np.array(im.convert('RGBA')))
    g=stamp_thigh(im.convert('RGBA'),thigh)
    return glowpass(g,halo=True,zone=ndi.binary_dilation(u,structure=S8,iterations=3),extra_zones=[(thigh[0],thigh[1],4)])[0]
