import sys, numpy as np
from PIL import Image
import plmt as PM
SEG, OV, HH = PM.SEG, PM.OV, PM.HH
def assemble(code_path, seed0, out):
    code = np.array(Image.open(code_path).convert('RGBA')); W = code.shape[1]
    starts = [s for (s,) in PM.segs(W)]; segs = [np.array(Image.open(f'pl/seg{i}_{seed0 + i}_0.png').convert('RGB')).astype(int) for i in range(len(starts))]
    canvas = np.zeros((HH, W, 3), int); n = len(starts)
    for i, s in enumerate(starts):                       # the non-overlapping middle of every segment
        for k in range(OV, SEG - OV): canvas[:, (s + k) % W] = segs[i][:, k]
    for i in range(n):                                   # overlap between segment i (its right end) and i+1 (its left end): least-difference seam
        a = segs[i][:, SEG - OV:]; b = segs[(i + 1) % n][:, :OV]; cost = np.abs(a - b).sum(-1).astype(float)
        dp = cost.copy()
        for y in range(1, HH):
            prev = dp[y - 1]; best = np.minimum(prev, np.minimum(np.roll(prev, 1), np.roll(prev, -1))); best[0] = min(prev[0], prev[1]); best[-1] = min(prev[-1], prev[-2]); dp[y] += best
        x = int(dp[-1].argmin()); seam = [0] * HH
        for y in range(HH - 1, -1, -1):
            seam[y] = x
            if y: c = [(dp[y - 1][xx], xx) for xx in (x - 1, x, x + 1) if 0 <= xx < OV]; x = min(c)[1]
        s2 = starts[(i + 1) % n]
        for y in range(HH):
            for k in range(OV): canvas[y, (s2 + k) % W] = a[y, k] if k < seam[y] else b[y, k]
    sky = np.array(PM.SKY); skyish = np.abs(canvas - sky).sum(-1) < 14
    out_a = code.copy().astype(int)
    al = code[:HH, :, 3] > 0
    use = al & ~skyish; out_a[:HH][use, :3] = canvas[use]
    # rows below the redraw: its own darkest foothill tone
    foot = np.median(canvas[HH - 6:HH][al[HH - 6:HH]], axis=0).round().astype(int); out_a[HH:, :, :3] = foot; out_a[HH:, :, 3] = 255
    im = Image.fromarray(out_a.astype(np.uint8), 'RGBA')
    rgb = im.convert('RGB').quantize(40, dither=Image.Dither.NONE).convert('RGB'); q = np.array(rgb); res = out_a.copy(); res[..., :3] = q; res[code[..., 3] == 0] = 0
    Image.fromarray(res.astype(np.uint8), 'RGBA').save(out); print('kept code px inside silhouette', int((al & skyish).sum()), 'colours', len({tuple(c) for c in res[res[..., 3] > 0][:, :3]}))
if __name__ == '__main__': assemble(sys.argv[1], int(sys.argv[2]), sys.argv[3])
