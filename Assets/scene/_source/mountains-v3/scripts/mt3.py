"""Mountains v3 (2026-11-29): a 3D heightfield (star-shaped peaks with radiating ridges and gullies, ridged noise for spurs) lit by the moon
(upper right), drawn front-on with nearer ridges hiding farther ones, then reduced to a few flat tones. 640x240 tile, 1:1, tiles in x.
The low valley stays at tile column 270 (it sits under the moon)."""
import math, random, os
import numpy as np
from PIL import Image
from scipy import ndimage
W, H, D = int(os.environ.get('MTW', 640)), 240, 420
VX = 270
def wrapd(d): return (d + W / 2) % W - W / 2
def pnoise(cx, cz, seed):
    """value noise, periodic in x (cx cells across the tile), cz px per cell in depth; returns (D, W) in 0..1"""
    cx = cx * W // 640
    r = np.random.RandomState(seed); gz = D // cz + 3
    g = r.rand(gz, cx)
    xs = np.arange(W) * cx / W; zs = np.arange(D) / cz
    x0 = xs.astype(int) % cx; x1 = (x0 + 1) % cx; z0 = zs.astype(int); fx = xs - xs.astype(int); fz = zs - z0
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz)
    a = g[z0][:, x0]; b = g[z0][:, x1]; c = g[z0 + 1][:, x0]; d = g[z0 + 1][:, x1]
    return a * (1 - fx) * (1 - fz[:, None]) + b * fx * (1 - fz[:, None]) + c * (1 - fx) * fz[:, None] + d * fx * fz[:, None]
def ridged(seed, octs=((5, 120), (10, 60), (20, 30), (40, 15), (80, 8)), gain=2.0):
    out = np.zeros((D, W)); w = 1.0; amp = 1.0; tot = 0
    for i, (cx, cz) in enumerate(octs):
        n = 1 - np.abs(pnoise(cx, cz, seed + i) * 2 - 1); n = n * n * w
        out += n * amp; tot += amp; w = np.clip(n * gain, 0, 1); amp *= 0.5
    return out / tot
class Peak:
    def __init__(s, x, z, A, R, rng, k=None, depth=0.5):
        s.x, s.z, s.A, s.R = x, z, A, R
        k = k or rng.randint(5, 7); base = rng.uniform(0, 2 * math.pi); gaps = np.array([rng.uniform(0.6, 1.5) for _ in range(k)]); gaps = gaps / gaps.sum() * 2 * math.pi
        s.dirs = (base + np.cumsum(gaps)) % (2 * math.pi); s.depth = depth; s.sq = rng.uniform(0.7, 1.0)
        s.k2 = rng.randint(15, 22); s.k3 = rng.randint(34, 46); s.ph = [rng.uniform(0, 6.28) for _ in range(5)]
def heightfield(peaks, seed, warp=18, spur=0.30, foot=None, gully=0.22, fine=0.10, crag=5.0):
    X = np.arange(W)[None, :] * np.ones((D, 1)); Z = np.arange(D)[:, None] * np.ones((1, W))
    wx = (pnoise(6, 90, seed + 50) - 0.5) * 2 * warp + (pnoise(16, 36, seed + 51) - 0.5) * warp * 0.6
    wz = (pnoise(6, 90, seed + 52) - 0.5) * 2 * warp + (pnoise(16, 36, seed + 53) - 0.5) * warp * 0.6
    wa = (pnoise(10, 50, seed + 54) - 0.5) * 1.3                                  # the ridges wander as they descend
    R = ridged(seed + 60)
    h = np.zeros((D, W)); own = np.zeros((D, W), int)
    for i, p in enumerate(peaks):
        dx = wrapd(X + wx - p.x); dz = (Z + wz - p.z) / p.sq
        d = np.hypot(dx, dz); th = np.arctan2(dz, dx) + wa * np.minimum(1, d / 60)
        rho = np.full((D, W), 9.0)
        for a in p.dirs:
            rho = np.minimum(rho, np.abs((th - a + math.pi) % (2 * math.pi) - math.pi))
        gap = 2 * math.pi / len(p.dirs); rho = np.clip(rho / (gap * 0.5), 0, 1)       # 0 on a ridge line, 1 mid-gully
        reff = p.R * (1 - p.depth * rho ** 0.8)
        hp = p.A * (1 - d / reff)
        # secondary gullies running down the fall line (functions of the angle round the summit), deeper lower down
        th2 = th + 0.25 * np.sin(d / 23.0 + p.ph[3])
        g2 = np.abs(np.sin(p.k2 * th2 / 2 + p.ph[0] + 0.9 * np.sin(3 * th2 + p.ph[1])))
        g3 = np.abs(np.sin(p.k3 * th2 / 2 + p.ph[2] + 1.3 * np.sin(5 * th2 + p.ph[4])))
        fall = np.clip(d / (p.R * 0.45), 0.1, 1)
        hp = hp * (1 - gully * g2 * fall - fine * g3 * fall)
        hp = hp * (1 - spur * (1 - R) * np.clip(d / (p.R * 0.5), 0.15, 1))          # spurs and side gullies, stronger away from the summit
        m = hp > h; h[m] = hp[m]; own[m] = i + 1
    if foot is not None:
        m = foot > h; h[m] = foot[m]; own[m] = 0
    Rh = ridged(seed + 70, octs=((40, 16), (80, 8), (160, 4)))
    h = h + crag * (Rh - 0.5) * np.clip(h / 60, 0, 1)                               # craggy crests and broken rock
    return np.maximum(h, 0), own, R
def light(h, L=(0.78, 0.40, -0.48), steps=70):
    """returns (lambert 0..1, cast-shadow mask). L = direction TO the moon: right, up, toward the viewer."""
    L = np.array(L) / np.linalg.norm(L)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2; gz = np.gradient(h, axis=0)
    n = np.stack([-gx, np.ones_like(h), -gz], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    lam = np.clip((n * L).sum(-1), 0, 1)
    sh = np.zeros_like(h, bool)
    for t in range(2, steps * 3, 3):
        sx = int(round(L[0] * t)); sz = int(round(L[2] * t))
        hh = np.roll(h, -sx, 1)
        if sz < 0: hh = np.concatenate([np.repeat(hh[:1], -sz, 0), hh[:sz]], 0)
        elif sz > 0: hh = np.concatenate([hh[sz:], np.repeat(hh[-1:], sz, 0)], 0)
        sh |= hh > h + L[1] * t + 1.5
    return lam, sh, n
def project(h, attrs, y0):
    """front view, nearer terrain hides farther: per pixel the first depth (from the viewer) whose height reaches that row"""
    top = np.full(W, float(H)); zi = np.full((H, W), -1, int); Y = np.arange(H)[:, None]
    for z in range(D):
        nt = y0 - h[z]
        m = (Y >= np.ceil(nt)[None, :]) & (Y < np.ceil(top)[None, :]) & (h[z] > 0.5)[None, :]
        zi[m] = z; top = np.where(h[z] > 0.5, np.minimum(top, nt), top)
    vis = zi >= 0; xs = np.arange(W)[None, :] * np.ones((H, 1), int)
    out = {k: np.where(vis, v[np.clip(zi, 0, D - 1), xs], 0) for k, v in attrs.items()}
    return vis, zi, out
def mode_filter(idx, vis, it=1):
    """3x3 majority vote: removes single-pixel speckle, keeps edges"""
    for _ in range(it):
        best = idx.copy(); cnt = np.zeros(idx.shape, int)
        for v in np.unique(idx[vis]):
            c = ndimage.uniform_filter((idx == v).astype(float), 3, mode='wrap') * 9
            m = c > cnt; best[m] = v; cnt = np.maximum(cnt, np.round(c).astype(int))
        idx = np.where(vis, best, idx)
    return idx
def despeck(idx, vis, minsize=5):
    out = idx.copy()
    for v in np.unique(idx[vis]):
        lab, n = ndimage.label((idx == v) & vis)
        if not n: continue
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        small = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s < minsize])
        if small.any():
            # replace by the most common neighbour tone
            nb = ndimage.grey_dilation(np.where(small, -1, idx), size=3)
            out[small] = np.where(nb[small] >= 0, nb[small], idx[small])
    return out
