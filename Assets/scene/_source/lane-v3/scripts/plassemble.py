import random, numpy as np
from PIL import Image
import finals as FN, opts as O
def lane_from(h0, h1, seed=3):
    code = np.array(Image.open('code_lane-2track_640x36.png')).astype(int)
    a0 = np.array(Image.open(h0).convert('RGBA')).astype(int); a1 = np.array(Image.open(h1).convert('RGBA')).astype(int)
    out = np.zeros_like(code); r = random.Random(seed)
    for c in range(640):
        # position of col c in each half
        p0 = (c + 16) % 640; p1 = (c - 304) % 640
        in0 = p0 < 352; in1 = p1 < 352
        if in0 and in1:
            d0 = min(p0, 351 - p0); d1 = min(p1, 351 - p1); t = d1 / (d0 + d1 + 1e-6)       # weight of half1
            for y in range(36): out[y, c] = a1[y, p1] if r.random() < t else a0[y, p0]
        elif in0: out[:, c] = a0[:, p0]
        else: out[:, c] = a1[:, p1]
    out[..., 3] = code[..., 3]; out[code[..., 3] == 0] = 0
    return out
def yard_from(p):
    code = np.array(Image.open('code_lane-yard_360x36.png')).astype(int); a = np.array(Image.open(p).convert('RGBA')).astype(int)
    a[..., 3] = code[..., 3]; a[code[..., 3] == 0] = 0; return a
if __name__ == '__main__':
    F = FN.build()
    la = lane_from('pl/lane_6102_0.png', 'pl/lane_6111_0.png'); ya = yard_from('pl/yard_6201_0.png')
    O.to_img(la).save('pl_lane-2track_640x36.png'); O.to_img(ya).save('pl_lane-yard_360x36.png')
    sl, _ = FN.puddles(FN.wet(la, FN.GG, FN.GV), F['info']['RUT']); O.to_img(sl).save('pl_storm-lane-2track_640x36.png')
    sy = ya.astype(float); g = FN.grassy(ya); o = (ya[..., 3] > 0) & ~g; lum = 0.299*ya[...,0]+0.587*ya[...,1]+0.114*ya[...,2]
    sy[g, :3] *= np.array(FN.GG); sy[o & (lum < 58), :3] *= np.array(FN.YR); sy[o & (lum >= 58), :3] *= np.array(FN.GV)
    O.to_img(np.round(sy)).save('pl_storm-lane-yard_360x36.png')
