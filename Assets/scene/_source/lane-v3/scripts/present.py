import numpy as np
from PIL import Image, ImageDraw, ImageFont
import opts as O, scene as S
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15)
def label(d, x, y, t):
    w = d.textlength(t, font=F); d.rectangle([x, y, x + w + 12, y + 24], fill=(0, 0, 0)); d.text((x + 6, y + 3), t, fill=(255, 255, 255), font=F)
def stack(rows, name, crop, scale=1):
    w = (crop[2] - crop[0]) * scale; h = (crop[3] - crop[1]) * scale
    s = Image.new('RGB', (w, (h + 8) * len(rows) - 8), (36, 36, 36)); d = ImageDraw.Draw(s)
    for i, (t, c) in enumerate(rows):
        s.paste(c.convert('RGB').crop(crop).resize((w, h), Image.NEAREST), (0, i * (h + 8))); label(d, 8, i * (h + 8) + 8, t)
    s.save(name); return s
A = O.make((10, 13), (29, 33), top='break', brk_line=6.0)
C = O.make((9, 14), (28, 34), top='break', brk_line=5.0)
hz = O.field_haze()
import lane3 as L3
B = O.make((10, 13), (29, 33), top='break', brk_line=6.0, far_tones=L3.FAR_HAZE); B[0].save('optB_lane_640x36.png'); B[1].save('optB_yard_360x36.png')
A[0].save('optA_lane_640x36.png'); A[1].save('optA_yard_360x36.png'); C[0].save('optC_lane_640x36.png'); C[1].save('optC_yard_360x36.png'); hz.save('optB_field_640x78.png')
def sc(W, H, bw, **k): return S.scene(W, H, bw, **k)[0]
kA = dict(lane=A[0], yard=A[1], lane_x0=234); kB = dict(lane=B[0], yard=B[1], lane_x0=234, field=hz); kC = dict(lane=C[0], yard=C[1], lane_x0=234)
L = lambda **k: sc(1366, 480, 368, **k)
stack([('NOW', L()), ('A  narrow tire tracks', L(**kA)), ('B  = A + far grass hazed (lighter, cooler)', L(**kB)), ('C  medium tire tracks', L(**kC))], 'out_1_laptop.png', (0, 250, 1366, 480))
NB = dict(zombies=False, barricade=None)
stack([('NOW', L(**NB)), ('A / B  narrow tracks', L(**NB, **kA)), ('C  medium tracks', L(**NB, **kC))], 'out_2_church-join_zoom.png', (300, 384, 760, 480), 3)
stack([('NOW', L(**NB)), ('A', L(**NB, **kA)), ('B', L(**NB, **kB))], 'out_3_village-depth_zoom.png', (380, 330, 840, 480), 3)
Ph = lambda **k: sc(800, 306, 188, **k)
stack([('NOW  (phone 800 wide)', Ph()), ('A', Ph(**kA)), ('B', Ph(**kB)), ('C', Ph(**kC))], 'out_4_phone.png', (0, 120, 800, 306), 2)
