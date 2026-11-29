"""Churchyard + trampled apron (v3): the old yard's dirt, then a worn apron in front of the barricade where the wheel ruts widen and fade into the dirt and the grass breaks up into clumps and tufts."""
import random, math
import numpy as np
from PIL import Image
from scipy import ndimage
import lane3 as L3
P = '/mnt/user-data/uploads/Deadline/Assets/scene/'
YW, H = 360, 36
DIRT = [(48, 48, 45), (54, 54, 50), (59, 58, 54)]
RAMP = [(54, 54, 50), (61, 61, 57), (68, 69, 64), (75, 77, 71), (82, 84, 78)]
OFF = 75          # the yard's left edge is 149 px left of the lane tile's origin on screen = 74.5 art px (the game draws them half an art pixel apart)
def noise(cw, ch, seed, W=YW):
    g = np.random.RandomState(seed).rand(H // ch + 3, W // cw + 3)
    return ndimage.zoom(g, (ch, cw), order=3)[:H, :W]
def build(lane, info, seed=3, reach=1.0, tongue=38):
    """lane: the 640x36 lane tile (int RGBA) and its info; returns the yard overlay (YW x 36 int RGBA)."""
    old = np.array(Image.open(P + 'lane-yard.png').convert('RGBA')).astype(int)
    y = np.zeros((H, YW, 4), int); y[:, :280] = old
    core = y[..., 3] > 0
    edge = np.array([np.nonzero(core[r])[0].max() if core[r].any() else -1 for r in range(H)])
    e2 = edge.astype(float).copy()
    top0 = int(np.argmax(edge >= 0))
    e2[:top0] = edge[top0] + (top0 - np.arange(top0)) * 2.0        # carry the diagonal up to row 0
    e2 = ndimage.gaussian_filter1d(e2, 1.5)
    far, near = info['far'], info['near']; fc = (far[0] + far[1]) / 2; nc = (near[0] + near[1]) / 2; cc = (fc + nc) / 2
    rows = np.arange(H)
    # how far the bare ground reaches past the yard's old edge, per row: long along the two ruts, short on the shoulders and at the crown's centre
    def bump(c, w): return np.exp(-((rows - c) / w) ** 2)
    reach_g = (9 + 30 * bump(fc, 3.2) + 34 * bump(nc, 3.6) + 6 * bump(cc, 5)) * reach      # grass starts here (bare ground up to it)
    reach_r = (26 + 22 * bump(fc, 3.0) + 26 * bump(nc, 3.4)) * reach                        # the dirt-to-gravel ramp ends here on rut rows
    xx = np.arange(YW)[None, :] * np.ones((H, 1)); t_g = (xx - e2[:, None]) / reach_g[:, None]
    n1 = noise(9, 4, seed + 1); n2 = noise(5, 3, seed + 2); n3 = noise(16, 5, seed + 3)
    bare = (t_g + (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.35) < 1.0
    bare |= core
    # lane tile under the overlay (so the overlay can end exactly on it)
    lx = (np.arange(YW) - OFF) % L3.W
    laneG = info['G'][:, lx]; laneR = info['RUT'][:, lx]; laneOP = info['OP'][:, lx]
    out = np.zeros((H, YW, 4), int)
    # 1. bare ground: the yard's dirt; the two wheel ruts run on into it as tapering tongues that darken from gravel to dirt
    s_ = xx - e2[:, None]
    wob = np.round((noise(30, 36, seed + 4)[0:1, :] - 0.5) * 1.6)                      # the tongues wander a little
    taper = np.clip((s_ + tongue) / tongue, 0, 1) ** 0.75
    def nominal(c, hw): return np.abs(rows[:, None] - (c + wob)) <= (hw * taper - 0.35)
    tong = (s_ < 0) & (nominal(fc, (far[1] - far[0] + 1) / 2) | nominal(nc, (near[1] - near[0] + 1) / 2)) & (taper > 0.08)
    tong |= (s_ >= 0) & laneR
    k = np.clip(np.round(4.0 * (s_ + tongue * 0.8) / (tongue * 0.8 + 10) + (n3 - 0.5) * 1.5 + (n2 - 0.5) * 0.6), 1, 4).astype(int)
    halo = ndimage.binary_dilation(tong, structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]])) & ~tong & (n2 > 0.42)
    dv = (noise(26, 7, seed + 5) * 0.6 + noise(12, 4, seed + 6) * 0.4 - 0.5) * 2.4
    d = np.zeros((H, YW, 3), int); d[:] = DIRT[1]; d[dv > 0.55] = DIRT[2]; d[dv < -0.55] = DIRT[0]
    col = d.copy(); col[core] = y[core, :3]
    col[halo] = np.array(RAMP)[np.clip(k - 2, 1, 4)][halo]
    col[tong] = np.array(RAMP)[k][tong]
    k[~tong] = 0
    paint = bare & (laneOP | core)
    paint &= ~(laneR & tong & (k >= 4) & ~core)            # the lane tile's own gravel shows from where the tongue has reached the gravel tone
    out[paint, :3] = col[paint]; out[paint, 3] = 255
    # 1b. the strip above the dirt (far ground): the lane tile's own far strip without its tall weeds, and a ragged top edge for the dirt
    if info.get('brk') is not None:
        pre = info['pre'][:, lx]; by = info['brk'][lx]
        topn = noise(7, 36, seed + 7)[0, :]
        cut = core & (rows[:, None] < (4 + np.round(topn * 2.6))[None, :]) & (xx < e2[4] - 4)      # bites out of the dirt's straight top edge
        paint &= ~cut
        out[cut] = 0
        cover = (rows[:, None] <= by[None, :] + 1) & ~paint & (xx < (e2[:, None] + reach_g[:, None] * 0.6)) & (pre[..., 3] > 0)
        out[cover] = pre[cover]
    # 2. pebbles on the ramp (denser the further out)
    r = random.Random(seed + 9)
    for gy in range(3, H - 1, 3):
        for gx in range(150, YW - 1, 5):
            x = gx + r.randint(0, 4); yy = gy + r.randint(0, 2)
            if x >= YW - 1 or yy >= H - 1 or not (paint[yy, x] and paint[yy + 1, x]) : continue
            kk = k[yy, x]
            if r.random() > (0.05, 0.22, 0.4, 0.6, 0.7)[kk]: continue
            q = r.random()
            if q < 0.5: out[yy, x, :3] = L3.PEB_L if kk >= 2 else (84, 82, 78); out[yy + 1, x, :3] = (33, 34, 32) if kk < 2 else L3.PEB_S
            elif q < 0.8: out[yy, x, :3] = L3.PEB_W if kk >= 2 else (72, 70, 67)
            else: out[yy, x, :3] = (36, 37, 34) if kk < 2 else L3.PEB_S
    # 3. grass edge: a dark lip where bare ground meets grass below it, and loose tufts on the bare ground near the grass
    G2 = ~paint & laneG                                   # grass that still shows
    above_bare = np.roll(paint, 1, axis=0); above_bare[0] = False
    rnd = random.Random(seed + 12)
    tl = []
    for gy in range(4, H - 1, 4):
        for gx in range(150, YW - 4, 6):
            x = gx + rnd.randint(0, 5); yy = gy + rnd.randint(0, 3)
            if yy >= H - 1 or x >= YW - 4 or not paint[yy, x] or core[yy, x]: continue
            tt = t_g[yy, x]
            if tt < 0.25 or tong[yy, x] or tong[min(yy + 1, H - 1), x]: continue
            if rnd.random() > 0.15 + 0.5 * tt: continue
            tl.append((x, yy, rnd.randint(1, 3)))
    for x, yy, nb in tl:
        w = nb + 1
        for dx in range(-1, w):
            if 0 <= x + dx < YW: out[yy, x + dx, :3] = D0 = L3.D0; out[yy, x + dx, 3] = 255
        for b in range(nb):
            h = rnd.randint(1, 3); bx = x + b * rnd.choice((1, 2))
            for q in range(1, h + 1):
                if yy - q >= 0 and bx < YW: out[yy - q, bx, :3] = L3.T if q == h else L3.L; out[yy - q, bx, 3] = 255
    return out, dict(edge=e2, bare=paint)
