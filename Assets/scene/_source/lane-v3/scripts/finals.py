"""Lane v3 finals (2026-11-29, Jeremy: A tracks + B hazed far grass, shoulder and church join approved). Dry + storm, code versions."""
import random, numpy as np
from PIL import Image
from scipy import ndimage
import lane3 as L3, apron as AP, opts as O
P = '/mnt/user-data/uploads/Deadline/Assets/scene/'
GG, GV, YR = (0.867, 0.92, 0.976), (0.78, 0.81, 0.846), (0.909, 0.944, 1.0)       # storm gains measured from the current storm strips
RIM, WATER, DEEP, REF1, REF2 = (24, 28, 40), (30, 36, 54), (32, 43, 58), (66, 76, 104), (96, 108, 138)
FREE = (40, 300)        # lane tile cols kept puddle-free: the barricade (cols ~91-210 of the first repeat) and the churchyard apron
def grassy(a): return ((a[..., 1] - a[..., 0]) >= 9) & (a[..., 3] > 0)
def wet(a, gains_g, gains_o):
    a = a.astype(float).copy(); g = grassy(a.astype(int)); o = (a[..., 3] > 0) & ~g
    a[g, :3] *= np.array(gains_g); a[o, :3] *= np.array(gains_o); return np.clip(np.round(a), 0, 255).astype(int)
def puddles(a, RUT, seed=5):
    r = random.Random(seed); W = a.shape[1]; placed = []
    rows = {'far': (10, 13), 'near': (29, 33)}
    plan = [('far', 330, 18), ('far', 455, 12), ('far', 560, 22), ('far', 8, 10), ('near', 318, 20), ('near', 402, 14), ('near', 500, 24), ('near', 610, 14)]
    for lane, x0, ln in plan:
        y0, y1 = rows[lane]
        for tries in range(12):
            x = x0 + r.randint(-6, 6); cy = r.randint(y0 + 1, y1 - 1)
            xs = [(x + i) % W for i in range(ln)]
            if any(FREE[0] <= xx < FREE[1] for xx in xs): continue
            ok = all(RUT[cy, xx] and RUT[cy + 1, xx] for xx in xs[1:-1])
            if ok: break
        else: continue
        for i, xx in enumerate(xs):                              # lens: 1 row at the ends, 2-3 in the middle
            t = i / (ln - 1); h = 1 if t < 0.12 or t > 0.88 else (3 if 0.3 < t < 0.7 and ln >= 16 and RUT[cy + 2, xx] else 2)
            for k in range(h):
                c = RIM if k == 0 else (DEEP if k == h - 1 else WATER)
                a[cy + k, xx, :3] = c
        rx = x + ln // 3 + r.randint(0, 3)                       # a moonlight streak on the water
        for i in range(r.randint(3, 5)): a[cy + 1, (rx + i) % W, :3] = REF1
        a[cy + 1, (rx + 1) % W, :3] = REF2
        placed.append((lane, x, ln))
    return a, placed
def build():
    lane, yard, info = O.make((10, 13), (29, 33), top='break', brk_line=6.0, far_tones=L3.FAR_HAZE)
    field = O.field_haze()
    la = np.array(lane).astype(int); ya = np.array(yard).astype(int)
    # storm lane
    sl = wet(la, GG, GV); sl, placed = puddles(sl, info['RUT'])
    # storm yard: the old storm yard wherever the old dry yard pixel is still used, the wet tone elsewhere
    od = np.array(Image.open(P + 'lane-yard.png').convert('RGBA')).astype(int); os_ = np.array(Image.open(P + 'storm-lane-yard.png').convert('RGBA')).astype(int)
    sy = ya.astype(float).copy(); g = grassy(ya); o = (ya[..., 3] > 0) & ~g
    lum = 0.299 * ya[..., 0] + 0.587 * ya[..., 1] + 0.114 * ya[..., 2]
    sy[g, :3] *= np.array(GG); sy[o & (lum < 58), :3] *= np.array(YR); sy[o & (lum >= 58), :3] *= np.array(GV)
    sy = np.clip(np.round(sy), 0, 255).astype(int)
    same = np.zeros(ya.shape[:2], bool); same[:, :280] = (ya[:, :280] == od).all(-1) & (od[..., 3] > 0)
    sy[:, :280][same[:, :280]] = os_[same[:, :280]]
    return dict(lane=lane, yard=yard, field=field, slane=O.to_img(sl), syard=O.to_img(sy), info=info, placed=placed)
if __name__ == '__main__':
    import scene as S
    F = build()
    for k, n in (('lane', 'lane-2track_640x36'), ('yard', 'lane-yard_360x36'), ('field', 'village-field_640x78'), ('slane', 'storm-lane-2track_640x36'), ('syard', 'storm-lane-yard_360x36')):
        F[k].save(f'code_{n}.png')
    print('puddles', F['placed'])
    c, _ = S.scene(1366, 480, 368, lane=F['slane'], yard=F['syard'], field=F['field'], lane_x0=234); c.convert('RGB').save('storm_laptop.png')
    c, _ = S.scene(1366, 480, 368, lane=F['slane'], yard=F['syard'], field=F['field'], lane_x0=234, zombies=False, barricade=None); c.convert('RGB').crop((300,380,1366,480)).resize((2132,200),Image.NEAREST).save('storm_zoom.png')
