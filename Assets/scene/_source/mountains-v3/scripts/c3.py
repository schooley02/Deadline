import os; os.environ['MTW'] = '1280'
import numpy as np
from PIL import Image
import build as B
EASE = ((716, 26, 1.15),)               # the squared-off left shoulder of the 770 massif becomes a slope
a = B.build('massif2', 'bold', 5, snowline=0.50, snow_ny=0.42, snow_drop=30, ease=EASE)
Image.fromarray(a, 'RGBA').save('C3.png')
old = np.array(Image.open('C2.png')); d = (old != a).any(-1); xs = np.nonzero(d.any(0))[0]; print('changed px', int(d.sum()), 'cols', xs.min(), xs.max(), 'rows', np.nonzero(d.any(1))[0].min(), np.nonzero(d.any(1))[0].max())
top = [int(np.argmax(a[:, x, 3] > 0)) for x in range(660, 760, 6)]; print('skyline 660..760', top)
def crop(arr, x0, x1, y0=10, y1=140, s=4):
    im = Image.fromarray(arr, 'RGBA'); bg = Image.new('RGBA', im.size, (41, 45, 76, 255)); bg.alpha_composite(im); return bg.crop((x0, y0, x1, y1)).resize(((x1 - x0) * s, (y1 - y0) * s), Image.NEAREST).convert('RGB')
A_, B_ = crop(old, 650, 830), crop(a, 650, 830); s = Image.new('RGB', (A_.width * 2 + 8, A_.height), (90, 0, 90)); s.paste(A_, (0, 0)); s.paste(B_, (A_.width + 8, 0)); s.save('dbg.png')
