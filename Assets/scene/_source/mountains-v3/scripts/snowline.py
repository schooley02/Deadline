"""Snow only above a snowline (mostly the higher peaks): below it the pale snow tones of the PixelLab redraw become moonlit rock.
usage: python3 snowline.py <line row> <out raw png>"""
import os, sys; os.environ['MTW'] = '1280'
import numpy as np
from PIL import Image
import mt3 as M
LINE = float(sys.argv[1]); out = sys.argv[2]
a = np.array(Image.open('C3_pl_raw.png').convert('RGBA')).astype(float); H, W = a.shape[:2]; vis = a[..., 3] > 0
lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
Y = np.arange(H)[:, None]
wav = (M.pnoise(14, 400, 31)[0] - 0.5) * 16 + (M.pnoise(60, 400, 32)[0] - 0.5) * 6          # the line wanders along the range
streak = M.pnoise(200, 18, 33)[:H]                                                          # narrow upright cells: snow hangs lower in some gullies
line = LINE + wav[None, :] + 20 * np.clip(streak - 0.45, 0, 1) ** 1.2 / 0.55 ** 1.2
below = vis & (Y >= line)
# pale tones -> lit rock: everything above lum 108 is pulled down toward it (shadow and mid tones untouched)
T = 108.0; k = np.where(lum > T, (T + (lum - T) * 0.28) / np.maximum(lum, 1), 1.0)
rock = a.copy(); rock[..., :3] = a[..., :3] * k[..., None]
l2 = lum * k; c0 = np.array((93.0, 96.0, 141.0)); tint = c0[None, None, :] * (l2 / 98.3)[..., None]          # keep the rock blue-violet, not grey
w = np.clip((lum - T) / 40, 0, 1)[..., None] * 0.6; rock[..., :3] = rock[..., :3] * (1 - w) + tint * w
a[below] = rock[below]
Image.fromarray(np.clip(np.round(a), 0, 255).astype(np.uint8), 'RGBA').save(out)
print('snow px (lum>150) before', int((vis & (lum > 150)).sum()), 'after', int((vis & (lum > 150) & ~below).sum()))
