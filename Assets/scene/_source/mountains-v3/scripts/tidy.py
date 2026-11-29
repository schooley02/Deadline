import numpy as np
from PIL import Image
from scipy import ndimage
a = np.array(Image.open('C3_pl_raw.png').convert('RGBA')).astype(int); H, W = a.shape[:2]; vis = a[..., 3] > 0
lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
# 1. stray pale flecks low on the slopes (small bright islands surrounded by much darker rock) take the rock colour around them
bright = vis & (lum > 135) & (np.arange(H)[:, None] > 70)
lab, n = ndimage.label(bright, structure=np.ones((3, 3))); fixed = 0
if n:
    sz = ndimage.sum(bright, lab, range(1, n + 1))
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        if sz[i - 1] > 16: continue
        y0, y1, x0, x1 = max(0, sl[0].start - 3), min(H, sl[0].stop + 3), max(0, sl[1].start - 3), min(W, sl[1].stop + 3)
        ring = vis[y0:y1, x0:x1] & ~bright[y0:y1, x0:x1]
        if ring.sum() < 12 or np.median(lum[y0:y1, x0:x1][ring]) > 112: continue      # part of a snowfield: leave it
        a[lab == i, :3] = np.median(a[y0:y1, x0:x1][ring][:, :3], axis=0).round().astype(int); fixed += 1
# 1b. the pi-shaped marks: thin upright pale strokes (1-2 px wide, 3+ px tall) with dark rock on both sides, low on a slope
legs = 0
for _ in range(2):
    lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]; br = vis & (lum > 150); dk = vis & (lum < 105)
    left = np.roll(dk, 2, 1) | np.roll(dk, 3, 1); right = np.roll(dk, -2, 1) | np.roll(dk, -3, 1)
    thin = br & left & right & (np.arange(H)[:, None] > 78)
    run = thin & np.roll(thin, 1, 0) & np.roll(thin, -1, 0)                  # middle of an upright run of 3+
    leg = thin & (run | np.roll(run, 1, 0) | np.roll(run, -1, 0))
    ys, xs = np.nonzero(leg)
    for y, x in zip(ys, xs):
        nb = a[max(0, y - 2):y + 3, max(0, x - 3):x + 4]; d = dk[max(0, y - 2):y + 3, max(0, x - 3):x + 4]
        if d.sum() >= 4: a[y, x, :3] = np.median(nb[d][:, :3], axis=0).round().astype(int); legs += 1
print('upright stroke px repainted', legs)
# 2. the foot of the range fades to one dark haze (the four redrawn pieces differ down there; it sits behind the tree line)
foot = np.array((33, 36, 68))
for y in range(118, H):
    k = min(1, (y - 118) / 34) ; k = round(k * 8) / 8; m = vis[y]
    a[y, m, :3] = np.round(a[y, m, :3] * (1 - k) + foot * k)
a[152:, :, :3] = foot; a[152:, :, 3] = 255
im = Image.fromarray(a.astype(np.uint8), 'RGBA'); q = np.array(im.convert('RGB').quantize(40, dither=Image.Dither.NONE).convert('RGB'))
a[..., :3] = q; a[a[..., 3] == 0] = 0
Image.fromarray(a.astype(np.uint8), 'RGBA').save('C3_pl.png'); print('flecks fixed', fixed, 'colours', len({tuple(c) for c in a[a[..., 3] > 0][:, :3]}), 'semi-transparent', int(((a[..., 3] > 0) & (a[..., 3] < 255)).sum()))
def crop(p, x0, x1, y0=10, y1=140, s=4):
    im = Image.open(p).convert('RGBA'); bg = Image.new('RGBA', im.size, (41, 45, 76, 255)); bg.alpha_composite(im); return bg.crop((x0, y0, x1, y1)).resize(((x1 - x0) * s, (y1 - y0) * s), Image.NEAREST).convert('RGB')
A_, B_ = crop('C2_pl.png', 650, 830), crop('C3_pl.png', 650, 830); s = Image.new('RGB', (A_.width * 2 + 8, A_.height), (90, 0, 90)); s.paste(A_, (0, 0)); s.paste(B_, (A_.width + 8, 0)); s.save('dbg.png')
im = Image.open('C3_pl.png').convert('RGBA'); bg = Image.new('RGBA', im.size, (41, 45, 76, 255)); bg.alpha_composite(im)
bg.crop((0, 0, 640, 170)).resize((1920, 510), Image.NEAREST).convert('RGB').save('full_a.png'); bg.crop((640, 0, 1280, 170)).resize((1920, 510), Image.NEAREST).convert('RGB').save('full_b.png')
