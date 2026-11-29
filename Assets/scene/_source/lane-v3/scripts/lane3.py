"""Lane art v3 (2026-11-29): narrower wheel ruts, a trampled apron where the lane meets the churchyard, and a far shoulder that separates the lane from the village ground.
640x36 art (shown 2x), tiles in x. Same palette / style as regrass.py (flat tones in soft clumps, separate tufts, separate pebbles)."""
import random, math
import numpy as np
from PIL import Image
from scipy import ndimage
W, H = 640, 36
D0, D1, M, L, T = (12, 26, 24), (21, 38, 34), (30, 50, 42), (41, 61, 53), (51, 73, 62)
FAR = [(25, 43, 38), (30, 50, 42), (35, 55, 47)]            # the village field's own tones, flatter (field unchanged)
FAR_HAZE = [(28, 47, 45), (34, 56, 52), (41, 63, 59)]     # to go with a hazed field
GR = [(74, 79, 76), (82, 84, 78), (88, 89, 84)]; RIM = (66, 70, 68)
PEB_L, PEB_W, PEB_S, PEB_D = (109, 109, 102), (99, 100, 95), (54, 58, 57), (60, 64, 63)

def vnoise(cw, ch, seed, W=W, H=H):
    r = np.random.RandomState(seed); gw, gh = max(1, W // cw), H // ch + 2
    g = r.rand(gh, gw); ys = np.arange(H) / ch; xs = np.arange(W) * gw / W
    y0 = ys.astype(int); x0 = xs.astype(int) % gw; x1 = (x0 + 1) % gw
    fy = (ys - y0)[:, None]; fx = (xs - xs.astype(int))[None, :]
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0]; b = g[y0][:, x1]; c = g[y0 + 1][:, x0]; d = g[y0 + 1][:, x1]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy

def wave(seed, amp, periods=(160, 64, 40)):
    r = random.Random(seed); x = np.arange(W); out = np.zeros(W)
    for p, a in zip(periods, (1.0, 0.6, 0.35)):
        k = round(W / p); out += a * np.sin(2 * math.pi * k * x / W + r.random() * 6.28)
    return out * amp / 1.6

def build(far=(10, 13), near=(29, 33), top='plain', seed=7, top_line=3.6, brk_line=5.0, far_top=0.6, far_tones=None, pebbles=0.75, grass_shift=None, verge_dark=False):
    """far / near: inclusive art rows of the two wheel ruts. top: far-shoulder treatment. returns RGBA int array."""
    rnd = random.Random(seed)
    yy = np.arange(H)[:, None] * np.ones((1, W))
    def band(y0, y1, s):
        a = y0 + wave(s, 0.9); b = y1 + 1 + wave(s + 1, 0.9)
        return (yy >= np.round(a)[None, :]) & (yy < np.round(b)[None, :])
    RUT = band(far[0], far[1], seed + 20) | band(near[0], near[1], seed + 30)
    topy = np.round(top_line + wave(seed + 40, 1.1, (160, 64, 32))).astype(int)
    OP = yy >= topy[None, :]
    G = OP & ~RUT
    a = np.zeros((H, W, 4), int)
    # gravel
    n = vnoise(24, 6, seed + 11) * 0.6 + vnoise(12, 4, seed + 12) * 0.4
    v = (n - 0.5) * 3.2
    col = np.zeros((H, W, 3), int); col[:] = GR[1]; col[v > 0.55] = GR[2]; col[v < -0.55] = GR[0]
    near_g = ndimage.binary_dilation(G, structure=np.array([[0, 1, 0], [0, 1, 0], [0, 0, 0]]))
    col[near_g & RUT] = RIM
    r = random.Random(seed + 13)
    for gy in range(4, H - 1, 3):
        for gx in range(0, W, 6):
            x = (gx + r.randint(0, 5) + ((gy // 3) % 2) * 3) % W; y = gy + r.randint(0, 2)
            if y >= H - 1 or r.random() > pebbles: continue
            x2 = (x + 1) % W
            if not (RUT[y, x] and RUT[y + 1, x] and RUT[y, x2] and RUT[y - 1, x]): continue
            k = r.random()
            if k < 0.45: col[y, x] = PEB_L; col[y + 1, x] = PEB_S
            elif k < 0.60: col[y, x] = col[y, x2] = PEB_W; col[y + 1, x] = col[y + 1, x2] = PEB_D
            elif k < 0.85: col[y, x] = PEB_S
            else: col[y, x] = PEB_W
    a[RUT, :3] = col[RUT]; a[RUT, 3] = 255
    # grass
    n1 = vnoise(16, 6, seed + 1) * 0.7 + vnoise(8, 4, seed + 2) * 0.3; n2 = vnoise(20, 5, seed + 3)
    g = np.zeros((H, W, 3), int); g[:] = M; g[n1 < 0.40] = D1; g[n2 > 0.68] = L
    below = np.roll(~G & OP, -1, axis=0); below[-1] = False; two = np.roll(~G & OP, -2, axis=0); two[-2:] = False
    g[below & G] = D0; g[two & G & (vnoise(10, 3, seed + 4) > 0.35)] = D1
    a[G, :3] = g[G]; a[G, 3] = 255
    brk = None
    if top == 'break':
        # far strip (rows above the break line): hazier, flatter, lighter = further away; near shoulder below it: darker, taller grass
        by = np.round(brk_line + wave(seed + 60, 0.8, (128, 53, 32))).astype(int)
        farz = (yy < by[None, :])
        nf = vnoise(40, 3, seed + 61) * 0.6 + vnoise(16, 2, seed + 62) * 0.4
        FT = far_tones or FAR; f = np.zeros((H, W, 3), int); f[:] = FT[1]; f[nf > 0.60] = FT[2]; f[nf < 0.36] = FT[0]
        a[:, :, :3] = np.where(farz[..., None], f, a[:, :, :3]); a[farz, 3] = 255
        ftop = np.round(far_top + wave(seed + 63, 0.7, (213, 80, 40))).astype(int)
        a[yy < ftop[None, :]] = 0
        nearz = G & ~farz & (yy < far[0] + 1)
        ns = np.zeros((H, W, 3), int); ns[:] = D1; ns[n1 < 0.45] = D0; ns[n2 > 0.72] = M
        a[nearz, :3] = ns[nearz]
        lip = nearz & ~np.roll(nearz & ~farz, 1, axis=0) ; a[lip & (yy == by[None, :]), :3] = D0
        brk = by; G = G & ~farz
    info = dict(brk=brk, pre=a.copy(), G=G, RUT=RUT, OP=OP, topy=topy, far=far, near=near)
    return a, info

BL, BS = (2, 4), (1, 2)
def tufts(a, info, seed=7, rows=None, scale=None, tone=lambda c, y: c, edge=True, inner=True, skip_top=False):
    """blade tufts on every grass top edge + separate tufts inside the grass. scale(y) -> (lo, hi) blade heights for far -> near size."""
    rnd = random.Random(seed + 50); G = info['G']
    out = []
    def blades(n, lo, hi):
        b = []; d = 0
        for _ in range(n):
            b.append((d, rnd.randint(lo, hi), rnd.choice((-1, 0, 0, 0, 1)))); d += rnd.choice((1, 2, 2, 3))
        return b
    sc = scale or (lambda y: (BL, BS))
    if edge:
        e = G & ~np.roll(G, 1, axis=0); e[0] = G[0]
        for y in range(H):
            if skip_top and y <= info['topy'].max(): continue
            nxt = -1
            for x in np.nonzero(e[y])[0]:
                if x < nxt: continue
                bl, bs = sc(y); q = rnd.random()
                if q < 0.50: out.append((x, y + 1, blades(rnd.randint(2, 4), *bl), True, 0)); nxt = x + rnd.randint(8, 15)
                elif q < 0.80: out.append((x, y + 1, blades(rnd.randint(1, 2), *bs), True, 0)); nxt = x + rnd.randint(4, 9)
                else: nxt = x + rnd.randint(10, 22)
    if inner:
        for gy in range(5, H, 6):
            for gx in range(0, W, 13):
                x = (gx + rnd.randint(0, 8) + ((gy // 6) % 2) * 6) % W; y = gy + rnd.randint(0, 4)
                if y >= H - 1 or rnd.random() < 0.28: continue
                if not (G[y, x] and G[y - 3, x] and G[y, (x + 6) % W] and G[min(y + 1, H - 1), x]): continue
                b = blades(rnd.randint(2, 4), *sc(y)[0]); out.append((x, y, b, False, max(d for d, _, _ in b) + 2))
    for x, y, bl, on_edge, cw in sorted(out, key=lambda t: t[1]):
        if not on_edge:
            for d in range(-1, cw):
                for y2, c in ((y, D0), (y - 1, D1)):
                    xx = (x + d) % W
                    if (y2 == y or 0 <= d < cw - 1) and G[y2, xx]: a[y2, xx, :3] = tone(c, y2)
        for d, h, lean in bl:
            for k in range(1, h + 1):
                y2 = y - k
                if y2 < 0: break
                xx = (x + d + (lean if k > (h + 1) // 2 else 0)) % W
                c = T if k >= h - (1 if h >= 5 else 0) else L
                if on_edge and k == 1: c = M
                a[y2, xx, :3] = tone(c, y2); a[y2, xx, 3] = 255
    return a
def weeds(a, info, seed=7, dens=0.62):
    """tall dark roadside grass standing on the break line, its blades rising in front of the far strip (the near plane's silhouette)"""
    rnd = random.Random(seed + 70); by = info['brk']; x = 0
    while x < W:
        q = rnd.random()
        if q < dens:
            n = rnd.randint(2, 5); d = 0
            for i in range(n):
                h = rnd.choice((2, 3, 3, 4, 4, 5, 6)); lean = rnd.choice((-1, 0, 0, 1)); xx0 = (x + d) % W; y0 = by[xx0] + rnd.randint(0, 1)
                for k in range(0, h + 1):
                    y2 = y0 - k; xx = (xx0 + (lean if k > h // 2 else 0)) % W
                    if y2 < 0: break
                    c = D0 if k < max(1, h - 2) else (D1 if k < h else M)
                    a[y2, xx, :3] = c; a[y2, xx, 3] = 255
                d += rnd.choice((1, 1, 2))
            x += d + rnd.randint(1, 4)
        else: x += rnd.randint(2, 7)
    return a
def save(a, name): Image.fromarray(np.clip(a, 0, 255).astype('uint8'), 'RGBA').save(name)
if __name__ == '__main__':
    a, info = build(); a = tufts(a, info); save(a, 'v3_plain.png')
    c = Image.new('RGBA', (1920, 36 * 3 * 2 + 12), (30, 50, 42, 255))
    c.paste(Image.open('/mnt/user-data/uploads/Deadline/Assets/scene/lane-2track.png').resize((1920, 108), Image.NEAREST), (0, 0))
    c.alpha_composite(Image.open('v3_plain.png').resize((1920, 108), Image.NEAREST), (0, 120)); c.save('cmp_plain.png')
