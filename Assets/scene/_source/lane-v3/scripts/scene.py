import json, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance
P='/mnt/user-data/uploads/Deadline'; A=P+'/Assets'
def img(p): return Image.open(f'{A}/{p}').convert('RGBA')
def paste(c, im, x, y):
    t=Image.new('RGBA',c.size,(0,0,0,0)); t.paste(im,(x,y)); c.alpha_composite(t)
def tile(c, im, y, x0):
    x = -(x0 % im.width)
    while x < c.width:
        paste(c,im,x,y); x += im.width
def layout(W,H,baseW,tier=3):
    tiers={k:tier for k in ['punctuality','defense','slain','nights','lurkers','heroes','habits','bestdays','goals']}
    js="const C=require('%s/js/config.js');global.CONFIG=C;const V=require('%s/js/villageLayout.js');const s=V.villageSlots(%d,%d,%d,120,%s,V.fromConfig(C));console.log(JSON.stringify({s,p:V.padRect(s),sh:s.map(V.shadowRect),r:V.roadRect(s,%d)}))"%(P,P,W,H,baseW,json.dumps(tiers),baseW)
    return json.loads(subprocess.check_output(['node','-e',js]))
FEET = {'career':0.383,'creativity':0.273,'financial':0.359,'health':0.32,'lifestyle':0.219,'relationships':0.047}
def scene(W,H,baseW,lane=None,yard=None,field=None,fore=None,zombies=True,barricade='solid',tier=3,lane_x0=235):
    """lane: 640x36 art (tiled), yard: 280x36 art; field: 640x78 art; fore: callable(c,d,hz) drawn after the buildings, before lane-level things."""
    d=layout(W,H,baseW,tier); slots=d['s']; hz=H-76
    c=Image.new('RGBA',(W,H),(11,11,36,255)); dr=ImageDraw.Draw(c)
    for y in range(H):
        t=y/H; dr.line([(0,y),(W,y)],fill=(int(11+18*t),int(11+20*t),int(36+34*t),255))
    paste(c,img('scene/moon.png'),W-30-58,12)
    tile(c,img('scene/mountains.png'),max(-44,hz-280),640-((W-(30+29-370))%640))
    tile(c,img('scene/treeline.png'),max(-8,hz-230),404-((W-(30+29-274))%404))
    f=field or img('scene/village-field.png'); f=f.resize((f.width*2,f.height*2),Image.NEAREST); tile(c,f,hz-90,0)
    lane=lane or img('scene/lane-2track.png'); yard=yard or img('scene/lane-yard.png')
    L=lane.resize((lane.width*2,lane.height*2),Image.NEAREST); tile(c,L,H-L.height,-(baseW-lane_x0))
    Y=yard.resize((yard.width*2,yard.height*2),Image.NEAREST); paste(c,Y,baseW-384,H-Y.height)
    # village layer (z 1): road, pad, signs, shadows, sprites
    r=d.get('r')
    if r:
        rd=img('scene/village-road.png'); rd=rd.resize((rd.width*2,rd.height*2),Image.NEAREST); tile(c,rd,r['top'],0)
    p=img('scene/village-pad.png').resize((d['p']['width'],d['p']['height']),Image.NEAREST); paste(c,p,d['p']['left'],d['p']['top'])
    if r:
        for s in r['signs']: paste(c,Image.open(P+'/'+s['url']).convert('RGBA'),s['left'],s['top'])
    rows={}
    for i,s in enumerate(slots): rows.setdefault(s['row'],[]).append(i)
    for row in ('far','back','front'):
        for i in rows.get(row,[]):
            rr=d['sh'][i]
            if not rr: continue
            sh=Image.open(P+'/'+rr['url']).convert('RGBA'); sh.putalpha(sh.split()[3].point(lambda v:int(v*rr['opacity']))); paste(c,sh,rr['left'],rr['top'])
        for i in rows.get(row,[]):
            s=slots[i]; im=img('Village/%s_t%d.png'%(s['kind'],tier))
            if s.get('brightness') and s['brightness']<1:
                al=im.split()[3]; im=ImageEnhance.Brightness(im.convert('RGB')).enhance(s['brightness']).convert('RGBA'); im.putalpha(al)
            paste(c,im,s['left'],s['top'])
    if fore: fore(c,d,hz)
    b=img('Base/base_100.png').resize((368,400),Image.NEAREST); paste(c,b.crop((0,0,368+min(0,baseW-368)+4,400)),baseW-372,H-398)
    gx=W-120-48
    for fn,h in (('graveyard-ground',80),('graveyard-fence-back',104),('graveyard-fence-front',48)):
        paste(c,img(f'scene/{fn}.png').resize((168,h),Image.NEAREST),gx,H-h)
    if barricade:
        bar=img(f'Barricade/barricade_{barricade}.png'); bar=bar.resize((238,196),Image.NEAREST).crop((0,0,238,150)); paste(c,bar,baseW-48-4,H-150)
    if zombies:
        zl=[]; fl=baseW+56; fr=W-170
        def add(cat,lane_i,x):
            z=img(f'Zombies/{cat}-zombie.png'); dx=round(88*(1-lane_i/2.0))+round(4-FEET[cat]*128)
            feet=(H-48)+(lane_i/2.0)*40
            zl.append((lane_i,z,int(x+dx),int(round(feet-128))))
        for cat,l in [('health',0),('financial',1),('career',2)]: add(cat,l,fl)
        add('career',1,fl+(fr-fl)*0.42); add('lifestyle',0,fl+(fr-fl)*0.62); add('relationships',2,fl+(fr-fl)*0.75)
        for l,z,x,y in sorted(zl,key=lambda v:v[0]):
            bb=z.getbbox(); sh=Image.new('RGBA',c.size,(0,0,0,0)); sd=ImageDraw.Draw(sh)
            cx=x+(bb[0]+bb[2])//2; fy=y+bb[3]-2; hw=(bb[2]-bb[0])//2+4
            sd.ellipse([cx-hw,fy-4,cx+hw,fy+4],fill=(8,8,18,110)); c.alpha_composite(sh)
            paste(c,z,x,y)
    return c,d
if __name__=='__main__':
    c,d=scene(1366,480,368); c.convert('RGB').save('cur_laptop.png')
    c,d=scene(1366,480,368,zombies=False,barricade=None); c.convert('RGB').save('cur_laptop_bare.png')
    c,d=scene(800,306,188); c.convert('RGB').save('cur_phone.png')
