# Lab-match pass for zombie fungus: recolour PixelLab/kit pod pixels to the Lab T1 cap greens and add the glow.
import numpy as np, colorsys
from PIL import Image
from scipy import ndimage as ndi
HI=(0xde,0xfa,0xbe); LT=(0xc6,0xe8,0xa8); BODY=(0xa0,0xc4,0x8c); GLOW=np.array((0x96,0xec,0x96),float)
def hls(a):
    r,g,b=[a[:,:,i]/255.0 for i in range(3)]
    mx=np.maximum(np.maximum(r,g),b); mn=np.minimum(np.minimum(r,g),b); l=(mx+mn)/2
    d=mx-mn; s=np.where(d==0,0,d/np.where(l<=0.5,mx+mn+1e-9,2-mx-mn+1e-9)); return l,s
def glowpass(im, halo=True, exclude=()):
    a=np.array(im.convert('RGBA')).astype(float); r,g,b,al=[a[:,:,i] for i in range(4)]
    l,s=hls(a); op=al>0
    greenish=op&(g>r+14)&(g>b+14)
    body=greenish&(l<0.76)&(((l>=0.60)&(s>=0.30))|((l>=0.50)&(s>=0.38)))
    for (x0,y0,x1,y1) in exclude:                                     # parts that never carry fungus (e.g. a pale clawed hand)
        body[y0:y1,x0:x1]=False
    # a pale highlight only counts as fungus when it touches a cap (keeps pale claws and teeth out)
    hi=greenish&(l>=0.76)&ndi.binary_dilation(body,structure=np.ones((3,3),bool))
    core=body|hi
    out=a.copy()
    out[hi,:3]=HI; out[body,:3]=LT
    near=ndi.binary_dilation(core,iterations=1)
    shade=greenish&~core&near&(l>=0.40)          # pod shadow pixels touching a cap
    out[shade,:3]=BODY
    pod=core|shade
    dist=ndi.distance_transform_cdt(~pod,metric='chessboard')
    dark=(r+g+b)<110                               # leave outlines alone
    for d,k in ((1,0.42),(2,0.26),(3,0.12)):
        m=op&~pod&~dark&(dist==d)
        out[m,:3]=out[m,:3]*(1-k)+GLOW*k
    if halo:
        for d,alpha in ((1,44),(2,22)):
            m=(~op)&(dist==d)
            out[m,:3]=GLOW; out[m,3]=alpha
    return Image.fromarray(np.clip(out,0,255).astype('uint8')), int(core.sum())
