"""Redraw one window of the PixelLab mountains from the eased code layout and stitch it into the assembled tile; then tidy the whole tile."""
import sys; sys.path.insert(0, '/home/claude/work')
import numpy as np
from PIL import Image
from scipy import ndimage
import plrun as P, plmt as PM
SEG, HH = PM.SEG, PM.HH; SKY = np.array(PM.SKY)
def window(code, x0):
    W = code.shape[1]; bg = np.zeros((HH, W, 3), np.uint8); bg[:] = PM.SKY; m = code[:HH, :, 3] > 0; bg[m] = code[:HH][m][:, :3]
    return Image.fromarray(bg[:, [(x0 + k) % W for k in range(SEG)]], 'RGB')
def seam(a, b):
    """a, b: (HH, n, 3) the same columns from the old and new picture; returns per-row cut column (least difference path)"""
    cost = np.abs(a.astype(int) - b.astype(int)).sum(-1).astype(float); n = cost.shape[1]; dp = cost.copy()
    for y in range(1, HH):
        p = dp[y - 1]; best = np.minimum(p, np.minimum(np.concatenate([[1e9], p[:-1]]), np.concatenate([p[1:], [1e9]]))); dp[y] += best
    x = int(dp[-1].argmin()); out = [0] * HH
    for y in range(HH - 1, -1, -1):
        out[y] = x
        if y: x = min((dp[y - 1][xx], xx) for xx in (x - 1, x, x + 1) if 0 <= xx < n)[1]
    return out
if __name__ == '__main__':
    code = np.array(Image.open('C3.png').convert('RGBA')); pl = np.array(Image.open('C2_pl.png').convert('RGBA')).astype(int); W = code.shape[1]
    x0, seed, lo, hi, band = 594, 7102, 650, 800, 32
    if '--run' in sys.argv:
        b0 = P.balance(); im = window(code, x0); im.save('pl/fix_in.png'); s, lr = P.run('mt', seed, im)
        print(lr[:300] if isinstance(lr, str) else ('saved', P.save_images(lr, 'pl/fix')), 'used', b0 - P.balance())
    new = np.array(Image.open('pl/fix_0.png').convert('RGB')).astype(int)
    full = pl.copy()
    sl = seam(pl[:HH, lo:lo + band, :3], new[:, lo - x0:lo - x0 + band]); sr = seam(new[:, hi - x0:hi - x0 + band], pl[:HH, hi:hi + band, :3])
    al = code[:HH, :, 3] > 0
    for y in range(HH):
        for x in range(lo + sl[y], hi + sr[y]):
            px = new[y, x - x0]
            if al[y, x] and np.abs(px - SKY).sum() >= 14: full[y, x, :3] = px; full[y, x, 3] = 255
            elif al[y, x]: full[y, x, :3] = code[y, x, :3]; full[y, x, 3] = 255
            else: full[y, x] = 0
    Image.fromarray(full.astype(np.uint8), 'RGBA').save('C3_pl_raw.png')
