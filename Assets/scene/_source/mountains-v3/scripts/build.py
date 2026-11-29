import math, random, sys
import numpy as np
from PIL import Image
import mt3 as M
W, H, D = M.W, M.H, M.D
PALS = {
 'soft': dict(far=[(60, 62, 102), (68, 70, 111), (77, 80, 122), (88, 91, 134), (100, 103, 146)], near=[(46, 48, 84), (52, 55, 92), (60, 63, 102), (69, 72, 112), (79, 83, 123)],
              foot=[(38, 41, 73), (43, 46, 80), (48, 52, 87), (54, 58, 94), (60, 64, 101)], snow=[(92, 96, 138), (116, 120, 160), (136, 140, 176)], haze=(52, 56, 92)),
 'bold': dict(far=[(52, 54, 96), (63, 65, 108), (76, 79, 123), (93, 96, 141), (112, 115, 160)], near=[(38, 40, 76), (46, 49, 87), (56, 60, 100), (68, 72, 114), (82, 86, 129)],
              foot=[(31, 34, 64), (36, 40, 72), (42, 46, 80), (49, 53, 89), (56, 61, 98)], snow=[(96, 101, 146), (128, 133, 174), (158, 163, 198)], haze=(50, 54, 90)),
}
def layout(kind, rng):
    """peaks: (x, z, A, R, range). y0 = the row of height 0."""
    P = []
    def add(x, z, A, R, rg, **k): P.append((M.Peak(x % W, z, A, R, rng, **k), rg))
    if kind == 'range':            # like the current skyline: many peaks, valley at 270
        for x, A in ((40, 150), (130, 112), (190, 128), (355, 104), (430, 132), (535, 158), (600, 140)):
            add(x + rng.uniform(-8, 8), rng.uniform(290, 330), A, A / rng.uniform(0.62, 0.8), 'far')
            add(x + rng.choice((-1, 1)) * rng.uniform(26, 44), rng.uniform(280, 320), A * rng.uniform(0.72, 0.86), A / rng.uniform(0.7, 0.95), 'far')
        for x, A in ((0, 92), (85, 84), (165, 70), (235, 52), (310, 58), (385, 82), (470, 74), (560, 96)):
            add(x + rng.uniform(-10, 10), rng.uniform(150, 190), A, A / rng.uniform(0.6, 0.85), 'near')
    else:                          # 'massif': fewer, bigger mountains (two great massifs and their shoulders), valley at 270
        for x, A, R in ((95, 150, 225), (500, 157, 235), (585, 136, 185)):
            add(x, rng.uniform(300, 330), A, R, 'far', k=7, depth=0.55)
        for x, A in ((30, 128), (165, 118), (395, 108), (445, 136)):
            add(x + rng.uniform(-6, 6), rng.uniform(285, 315), A, A / rng.uniform(0.62, 0.78), 'far')
        for x, A in ((10, 86), (120, 70), (200, 64), (262, 62), (318, 60), (410, 76), (540, 84), (625, 78)):
            add(x + rng.uniform(-10, 10), rng.uniform(150, 190), A, A / rng.uniform(0.55, 0.8), 'near')
    if kind == 'massif2':          # 1280 wide: ONE low valley (col 270, under the moon); where the 640 tile repeated it (col 910) stands a smaller peak
        P.clear()
        for x, A, R in ((95, 150, 225), (500, 157, 235), (585, 136, 185), (770, 146, 220), (1110, 154, 230), (1200, 132, 185)):
            add(x, rng.uniform(300, 330), A, R, 'far', k=7, depth=0.55)
        for x, A in ((30, 128), (165, 118), (395, 108), (445, 136), (680, 112), (845, 94), (912, 106), (985, 90), (1050, 118), (1262, 116)):
            add(x + rng.uniform(-6, 6), rng.uniform(285, 315), A, A / rng.uniform(0.62, 0.78), 'far')
        for x, A in ((10, 86), (120, 70), (200, 62), (244, 64), (272, 57), (300, 62), (345, 60), (410, 76), (540, 84), (625, 78), (700, 82), (790, 70), (870, 78), (950, 84), (1030, 72), (1120, 80), (1210, 88)):
            add(x + rng.uniform(-8, 8), rng.uniform(150, 190), A, A / rng.uniform(0.55, 0.8), 'near')
    nf = 11 * W // 640
    for i in range(nf):
        add(i * W / nf + rng.uniform(-14, 14), rng.uniform(50, 90), rng.uniform(34, 50), rng.uniform(70, 110), 'foot', k=4, depth=0.4)
    return P
def build(kind='range', pal='soft', seed=3, y0=172, snowline=0.60, spur=0.30, levels=(0.14, 0.30, 0.48, 0.66), snow_ny=0.50, snow_drop=22, extra=(), ease=()):
    rng = random.Random(seed); P = layout(kind, rng)
    for i, (ex, ez, eA, eR) in enumerate(extra): P.append((M.Peak(ex, ez, eA, eR, random.Random(900 + i)), 'far'))
    P = P; peaks = [p for p, _ in P]; rgs = np.array(['foot'] + [r for _, r in P])
    Rf = M.ridged(seed + 80, octs=((8, 40), (16, 20), (32, 10), (64, 5)))
    zz = np.arange(D)[:, None]; foot = (26 + 20 * Rf) * np.clip((zz - 6) / 20, 0, 1) * np.clip((95 - zz) / 30, 0, 1)
    h, own, R = M.heightfield(peaks, seed, spur=spur, foot=foot)
    for (cx, hw, S) in ease:                               # ease a squared-off wall into a slope: fill under a line of slope S, only near column cx
        h2 = h.copy()
        for dx in range(1, 60):
            h2 = np.maximum(h2, np.maximum(np.roll(h, dx, 1), np.roll(h, -dx, 1)) - S * dx)
        gap = h2 - h; k = np.clip((gap - 3) / 8, 0, 1); k = k * k * (3 - 2 * k)
        win = np.clip(1.5 - np.abs(M.wrapd(np.arange(W) - cx)) / hw, 0, 1)[None, :]
        rough = (M.pnoise(48, 12, seed + 95) - 0.5) * 5 + (M.pnoise(20, 30, seed + 96) - 0.5) * 8
        h = h + (gap + rough * np.clip(gap / 10, 0, 1)) * k * win
    lam, sh, n = M.light(h)
    Amax = np.array([0] + [p.A for p in peaks])[own]
    vis, zi, a = M.project(h, dict(lam=lam, sh=sh.astype(float), h=h, own=own.astype(float), R=R, ny=n[..., 1], Amax=Amax), y0)
    own2 = a['own'].astype(int); rg = rgs[own2]
    tone = np.digitize(a['lam'], levels); tone[a['sh'] > 0.5] = np.minimum(tone[a['sh'] > 0.5], 0)
    # snow: high on the far range, on slopes that can hold it; lower in the gullies
    sn = M.pnoise(16, 40, seed + 90)[np.clip(zi, 0, D - 1), np.arange(W)[None, :] * np.ones((H, 1), int)]
    line = a['Amax'] * snowline + (sn - 0.5) * 26 - (1 - a['R']) * snow_drop
    sf = M.pnoise(64, 10, seed + 91)[np.clip(zi, 0, D - 1), np.arange(W)[None, :] * np.ones((H, 1), int)]
    snow = vis & (rg == 'far') & (a['Amax'] > 120) & (a['h'] > line) & (a['ny'] + (sf - 0.5) * 0.25 > snow_ny)
    from scipy import ndimage as _nd
    lab, nl = _nd.label(snow)                                # no stray snow flecks: a snow patch is at least 14 px
    if nl:
        sz = _nd.sum(snow, lab, range(1, nl + 1)); snow &= ~np.isin(lab, [i + 1 for i, s in enumerate(sz) if s < 14])
    idx = tone.copy(); idx[snow] = 5 + np.clip(tone[snow] - 1, 0, 2) ; idx[snow & (a['sh'] > 0.5)] = 5
    code = idx + 10 * np.where(rg == 'far', 0, np.where(rg == 'near', 1, 2))
    code = M.mode_filter(code, vis, 1); code = M.despeck(code, vis, 6)
    p = PALS[pal]; out = np.zeros((H, W, 4), np.uint8)
    for r_i, key in enumerate(('far', 'near', 'foot')):
        for t in range(5): out[vis & (code == r_i * 10 + t)] = (*p[key][t], 255)
        for t in range(3): out[vis & (code == r_i * 10 + 5 + t)] = (*p['snow'][t], 255)
    # haze toward the foot, in flat steps
    for y in range(120, H):
        k = round(min(1, (y - 120) / 70) * 0.6 * 6) / 6; m = out[y, :, 3] > 0
        out[y, m, :3] = np.round(out[y, m, :3] * (1 - k) + np.array(p['haze']) * k).astype(np.uint8)
    # below the lowest drawn terrain: plain haze (hidden behind the tree line)
    hz = np.round(np.array(p['foot'][1]) * 0.4 + np.array(p['haze']) * 0.6).astype(np.uint8)
    for x in range(W):
        ys = np.nonzero(out[:, x, 3])[0]
        if len(ys): out[ys.max() + 1:, x] = (*hz, 255)
    out[166:] = (*hz, 255)
    return out
def view(arr, name, sky=(41, 45, 76), s=3, crop=186):
    im = Image.fromarray(arr, 'RGBA'); bg = Image.new('RGBA', im.size, (*sky, 255)); bg.alpha_composite(im); bg.crop((0, 0, W, crop)).resize((W * s, crop * s), Image.NEAREST).convert('RGB').save(name)
if __name__ == '__main__':
    kind, pal, seed = sys.argv[1], sys.argv[2], int(sys.argv[3])
    kw = dict(a.split('=') for a in sys.argv[4:]); kw = {k: float(v) for k, v in kw.items()}
    a = build(kind, pal, seed, **kw); Image.fromarray(a, 'RGBA').save(f'mt_{kind}_{pal}_{seed}.png'); view(a, f'view_{kind}_{pal}_{seed}.png')
    top = [int(np.argmax(a[:, x, 3] > 0)) for x in range(W)]; print('valley cols 236-304', [top[x] for x in range(236, 305, 8)], 'col 880-940', [top[x % W] for x in range(880, 941, 10)]); print('skyline min', min(top), 'max', max(top), 'col270', top[270], 'colours', len({tuple(c) for c in a[a[..., 3] > 0][:, :3]}))
